import { execFile, execFileSync } from "node:child_process";
import { existsSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import type { EngineOptionId } from "../../shared/engines";
import {
  looksLikeSqliteSchema,
  resolveAdaptedSetupSql,
} from "../../shared/dialect-sql";
import type {
  SqlResult,
  TableInfo,
} from "../../shared/desktop-api";
import { errorMessage } from "../../shared/format";
import { loadInstallState } from "../state/store";
import {
  artifactFor,
  getCatalogEntry,
  getPackage,
  type EngineKind,
} from "./catalog";
import {
  ensureEngineInstanceDirs,
  getInstanceDir,
  getPacksDir,
} from "./paths";
import { recoverCrashLeftovers, supervisor } from "./supervisor";
import {
  extractArchive,
  fetchAndVerifyArtifact,
  type DownloadProgress,
} from "./downloader";
import type { EngineDriver } from "./drivers/base";
import { SqliteDriver, isolatedSqliteRun } from "./drivers/sqlite";
import { PostgresDriver } from "./drivers/postgres";
import { MysqlDriver } from "./drivers/mysql";
import { findLocalDbExecutable, SqlServerDriver } from "./drivers/sqlserver";
import { emptyResult } from "./drivers/base";

type InstallPhase =
  | "detect"
  | "download"
  | "verify"
  | "extract"
  | "package";

interface InstallHooks {
  signal?: AbortSignal;
  onPhase?: (phase: InstallPhase) => void;
  onProgress?: (progress: DownloadProgress) => void;
}

interface MsiSpec {
  path: string;
  properties: string[];
}

function windowsComponentInstalled(): boolean {
  if (process.platform !== "win32") return false;
  const drivers = ["18", "17", "13", "11"];
  const odbc = drivers.some((version) => {
    try {
      execFileSync(
        "reg",
        [
          "query",
          `HKLM\\SOFTWARE\\ODBC\\ODBCINST.INI\\ODBC Driver ${version} for SQL Server`,
          "/ve",
        ],
        { stdio: "ignore" },
      );
      return true;
    } catch {
      return false;
    }
  });
  if (!odbc) return false;
  return findLocalDbExecutable() !== null;
}

function runElevated(msiFiles: MsiSpec[]): Promise<void> {
  const installs = msiFiles
    .map((spec) => {
      const args = [
        "/i",
        `"${spec.path}"`,
        "/qn",
        "/norestart",
        ...spec.properties,
      ].join(" ");
      return `$p = Start-Process -FilePath msiexec.exe -ArgumentList ${quotePowerShell(args)} -Wait -PassThru; if ($p.ExitCode -ne 0 -and $p.ExitCode -ne 3010 -and $p.ExitCode -ne 1638) { exit $p.ExitCode }`;
    })
    .join("\n");
  const scriptPath = join(
    tmpdir(),
    `logixzen-install-${Date.now().toString(36)}.ps1`,
  );
  writeFileSync(scriptPath, installs, "utf8");

  const launcher = [
    "$ErrorActionPreference = 'Stop'",
    "try {",
    `  $p = Start-Process -FilePath powershell.exe -Verb RunAs -Wait -PassThru -ArgumentList @('-NoProfile','-NonInteractive','-ExecutionPolicy','Bypass','-File',${quotePowerShell(
      scriptPath,
    )})`,
    "  exit $p.ExitCode",
    "} catch { [Console]::Error.WriteLine($_.Exception.Message); exit 1223 }",
  ].join("\n");

  return new Promise((resolve, reject) => {
    execFile(
      "powershell.exe",
      ["-NoProfile", "-NonInteractive", "-Command", launcher],
      { windowsHide: true, timeout: 900000 },
      (error, _stdout, stderr) => {
        try {
          rmSync(scriptPath, { force: true });
        } catch {}
        if (!error) {
          resolve();
          return;
        }
        const code = (error as { code?: number }).code;
        if (code === 1223 || /cancel/i.test(stderr)) {
          reject(
            new Error(
              "Administrator permission was declined. Approve the Windows prompt to install SQL Server.",
            ),
          );
          return;
        }
        reject(
          new Error(
            `SQL Server setup failed with exit code ${code ?? 1}: ${stderr.trim() || error.message}`,
          ),
        );
      },
    );
  });
}

function quotePowerShell(value: string): string {
  return `'${value.replace(/'/g, "''")}'`;
}

class EngineService {
  private driver: EngineDriver | null = null;
  private activeId: EngineOptionId | null = null;
  private schemaCache: { key: string; tables: TableInfo[] } | null = null;
  private schemaInFlight: { key: string; promise: Promise<TableInfo[]> } | null = null;
  private lifecycleTail: Promise<unknown> = Promise.resolve();

  private withLifecycleLock<T>(task: () => Promise<T>): Promise<T> {
    const run = this.lifecycleTail.then(task, task);
    this.lifecycleTail = run.then(
      () => undefined,
      () => undefined,
    );
    return run;
  }

  private invalidateSchema(): void {
    this.schemaCache = null;
    this.schemaInFlight = null;
  }

  public async initialize(): Promise<void> {
    await recoverCrashLeftovers();
    try {
      const loaded = await loadInstallState();
      this.activeId = loaded.state.activeOptionId ?? null;
    } catch {
      this.activeId = null;
    }
  }

  public activeEngineId(): EngineOptionId | null {
    return this.activeId;
  }

  public async install(
    id: EngineOptionId,
    hooks?: InstallHooks,
  ): Promise<void> {
    const entry = getCatalogEntry(id);
    const pkg = getPackage(id);
    if (entry === undefined || pkg === undefined) {
      throw new Error(`Unknown engine "${id}".`);
    }

    hooks?.onPhase?.("detect");
    ensureEngineInstanceDirs(id);

    if (pkg.kind === "embedded") {
      return;
    }

    const resolved = artifactFor(id);
    if (resolved === null) {
      throw new Error(
        `No ${pkg.name} package is available for this operating system.`,
      );
    }

    const packDir = getPacksDir(id, pkg.version);
    const marker = join(packDir, ".logixzen-ready");
    if (resolved.artifact.format !== "msi" && existsSync(marker)) return;

    const { artifact } = resolved;
    if (artifact.format === "msi" && windowsComponentInstalled()) return;
    hooks?.onPhase?.("download");
    const download = await fetchAndVerifyArtifact(
      id,
      artifact,
      hooks?.onProgress,
      hooks?.signal,
    );
    hooks?.onPhase?.("verify");

    if (artifact.format === "msi") {
      hooks?.onPhase?.("package");
      const companions = await Promise.all(
        (pkg.companions ?? []).map((companion) =>
          fetchAndVerifyArtifact(id, companion, undefined, hooks?.signal),
        ),
      );
      const specs: MsiSpec[] = [
        {
          path: download,
          properties: ["IACCEPTSQLLOCALDBLICENSETERMS=YES"],
        },
        ...companions.map((path) => ({
          path,
          properties: ["IACCEPTMSODBCSQLLICENSETERMS=YES"],
        })),
      ];
      await runElevated(specs);
      return;
    }

    hooks?.onPhase?.("extract");
    await extractArchive(download, packDir);
    if (!existsSync(packDir) || readdirSync(packDir).length === 0) {
      throw new Error(
        `The ${pkg.name} package was downloaded but could not be unpacked. Check free disk space and retry.`,
      );
    }
    writeFileSync(marker, pkg.version, "utf8");
  }

  public select(id: EngineOptionId): Promise<void> {
    return this.withLifecycleLock(() => this.selectUnlocked(id));
  }

  private async selectUnlocked(id: EngineOptionId): Promise<void> {
    if (this.activeId === id && this.driver !== null) {
      return;
    }
    await this.stopUnlocked();

    const entry = getCatalogEntry(id);
    const pkg = getPackage(id);
    if (entry === undefined || pkg === undefined) {
      throw new Error(`Unknown engine "${id}".`);
    }

    const driver = await this.createDriver(pkg.kind, id);
    try {
      await driver.connect();
    } catch (error) {
      try {
        await driver.disconnect();
      } catch {}
      throw error;
    }

    this.driver = driver;
    this.activeId = id;
    this.invalidateSchema();
  }

  private async createDriver(
    kind: EngineKind,
    id: EngineOptionId,
  ): Promise<EngineDriver> {
    if (kind === "embedded") {
      return new SqliteDriver();
    }
    if (id === "postgres") return new PostgresDriver();
    if (id === "mysql") return new MysqlDriver();
    if (id === "sqlserver") return new SqlServerDriver();
    throw new Error(`No driver is registered for "${id}".`);
  }

  public stop(): Promise<void> {
    return this.withLifecycleLock(() => this.stopUnlocked());
  }

  private async stopUnlocked(): Promise<void> {
    this.invalidateSchema();
    if (this.driver === null) {
      await supervisor.stopCurrent();
      return;
    }
    const driver = this.driver;
    this.driver = null;
    try {
      await driver.disconnect();
    } finally {
      await supervisor.stopCurrent();
    }
  }

  public detach(): Promise<void> {
    return this.withLifecycleLock(async () => {
      await this.stopUnlocked();
      this.activeId = null;
    });
  }

  private async ensureDriverUnlocked(): Promise<EngineDriver> {
    if (this.driver !== null) {
      return this.driver;
    }
    if (this.activeId === null) {
      const loaded = await loadInstallState();
      this.activeId = loaded.state.activeOptionId ?? null;
    }
    if (this.activeId === null) {
      throw new Error(
        "No database engine is selected. Install one from Setup.",
      );
    }
    await this.selectUnlocked(this.activeId);
    if (this.driver === null) {
      throw new Error("The selected engine could not be started.");
    }
    return this.driver;
  }

  public runSql(sql: string): Promise<SqlResult[]> {
    return this.withLifecycleLock(async () => {
      const started = performance.now();
      try {
        const driver = await this.ensureDriverUnlocked();
        const results = await driver.execute(sql, { maxRows: 10000, timeoutMs: 30000 });
        if (/^\s*\\c\b|\b(CREATE|ALTER|DROP|RENAME|USE|CONNECT|TRUNCATE|ATTACH|DETACH)\b/i.test(sql)) {
          this.invalidateSchema();
        }
        return results;
      } catch (error) {
        return [
          emptyResult(
            0,
            started,
            errorMessage(error),
          ),
        ];
      }
    });
  }

  public getSchema(force = false): Promise<TableInfo[]> {
    return this.withLifecycleLock(async () => {
      const driver = await this.ensureDriverUnlocked();
      const key = `${this.activeId ?? ""}:${driver.currentDatabase() ?? ""}`;
      if (!force && this.schemaCache && this.schemaCache.key === key) {
        return this.schemaCache.tables;
      }
      if (!force && this.schemaInFlight && this.schemaInFlight.key === key) {
        return this.schemaInFlight.promise;
      }
      const promise = driver
        .getSchema()
        .then((tables) => {
          if (`${this.activeId ?? ""}:${driver.currentDatabase() ?? ""}` === key) {
            this.schemaCache = { key, tables };
          }
          return tables;
        })
        .finally(() => {
          if (this.schemaInFlight?.key === key) {
            this.schemaInFlight = null;
          }
        });
      this.schemaInFlight = { key, promise };
      return promise;
    });
  }

  public listDatabases(): Promise<string[]> {
    return this.withLifecycleLock(async () => {
      const driver = await this.ensureDriverUnlocked();
      return driver.listDatabases();
    });
  }

  public useDatabase(name: string): Promise<void> {
    return this.withLifecycleLock(async () => {
      const driver = await this.ensureDriverUnlocked();
      await driver.useDatabase(name);
      this.invalidateSchema();
    });
  }

  public currentDatabase(): Promise<string | null> {
    return this.withLifecycleLock(async () => {
      if (this.driver === null) {
        return null;
      }
      return this.driver.currentDatabase();
    });
  }

  public initializeDatabase(
    setupSql?: string,
    name?: string,
    reset = false,
  ): Promise<void> {
    return this.withLifecycleLock(async () => {
      const driver = await this.ensureDriverUnlocked();
      this.invalidateSchema();
      const resolvedSql =
        setupSql !== undefined
          ? resolveAdaptedSetupSql(
              setupSql,
              looksLikeSqliteSchema(setupSql) ? "sqlite" : driver.dialect,
              driver.dialect,
            )
          : undefined;
      await driver.initializeDatabase(resolvedSql, name, reset);
    });
  }

  public async activePort(): Promise<number | null> {
    return this.driver?.port ?? null;
  }

  public async removePack(id: EngineOptionId): Promise<void> {
    const pkg = getPackage(id);
    if (pkg === undefined) return;
    const packDir = getPacksDir(id, pkg.version);
    if (existsSync(packDir)) {
      rmSync(packDir, { recursive: true, force: true });
    }
  }

  public async removeInstance(id: EngineOptionId): Promise<void> {
    const instanceDir = getInstanceDir(id);
    if (existsSync(instanceDir)) {
      rmSync(instanceDir, { recursive: true, force: true });
    }
  }

  public runIsolatedSql(setupSql: string, sql: string): Promise<SqlResult[]> {
    return this.withLifecycleLock(async () => {
      const started = performance.now();
      try {
        const driver = await this.ensureDriverUnlocked();
        const resolvedSetup = resolveAdaptedSetupSql(
          setupSql,
          looksLikeSqliteSchema(setupSql) ? "sqlite" : driver.dialect,
          driver.dialect,
        );
        if (driver instanceof SqliteDriver) {
          return isolatedSqliteRun(resolvedSetup, sql);
        }
        if (driver.isolatedRun !== undefined) {
          return await driver.isolatedRun(resolvedSetup, sql);
        }
        return [
          emptyResult(
            0,
            started,
            `Isolated execution is not supported for ${driver.dialect}.`,
          ),
        ];
      } catch (error) {
        return [
          emptyResult(
            0,
            started,
            errorMessage(error),
          ),
        ];
      }
    });
  }
}

export const engineService = new EngineService();
