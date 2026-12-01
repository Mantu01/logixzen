import { existsSync, readdirSync, rmSync, statSync } from "node:fs";
import { homedir } from "node:os";
import { join, resolve } from "node:path";
import { addonManager } from "../addons/manager";
import { addonDir } from "../addons/paths";
import type {
  BridgeResult,
  EngineCatalogEntry,
  EngineOffer,
  EngineOptionId,
  EngineStorageUsage,
  InstallationRecord,
  Job,
  JobKind,
  PlatformSnapshot,
  ProgressMeasure,
  StartJobRequest,
  VerificationResult,
} from "../../shared/engines";
import {
  ENGINE_CATALOG,
  resolveEngineOffers,
} from "../../shared/engine-catalog";
import { errorMessage } from "../../shared/format";
import { currentSnapshot, refreshSnapshot } from "../platform/snapshot";
import { deleteSecret } from "../secrets";
import {
  loadInstallState,
  mutateInstallState,
  updateInstallation,
  updateInstallationStatus,
} from "../state/store";
import { engineService } from "../engine/service";
import { getPackage } from "../engine/catalog";
import {
  getInstanceDataDir,
  getInstanceDir,
  getPacksDir,
} from "../engine/paths";
import { sqliteDatabasesDir } from "../paths";
import { jobManager, type JobRecord } from "./jobs";
import type { CreateStageSpec, StageExecutionContext } from "./jobs";
import { logPathFor } from "./logger";
import { failureResult } from "./validate";

function catalogEntry(optionId: EngineOptionId): EngineCatalogEntry {
  const entry = ENGINE_CATALOG.find((item) => item.id === optionId);
  if (entry === undefined) {
    throw new Error(`Unknown database engine "${optionId}".`);
  }
  return entry;
}

function bytesAt(target: string): number {
  let stats;
  try {
    stats = statSync(target);
  } catch {
    return 0;
  }
  if (!stats.isDirectory()) return stats.size;
  let total = 0;
  try {
    for (const entry of readdirSync(target)) {
      total += bytesAt(join(target, entry));
    }
  } catch {
    return 0;
  }
  return total;
}

function sqliteDbBytes(dir: string): number {
  if (!existsSync(dir)) return 0;
  let total = 0;
  try {
    for (const name of readdirSync(dir)) {
      if (/\.db(-wal|-shm)?$/i.test(name)) {
        total += bytesAt(join(dir, name));
      }
    }
  } catch {
    return 0;
  }
  return total;
}

async function recordReady(optionId: EngineOptionId): Promise<void> {
  const entry = catalogEntry(optionId);
  const loaded = await loadInstallState();
  const existing = loaded.state.installations.find(
    (item) => item.optionId === optionId,
  );
  const port = existing?.port ?? (await engineService.activePort());
  const now = new Date().toISOString();
  const defaultLocation =
    optionId === "sqlite"
      ? sqliteDatabasesDir()
      : getInstanceDataDir(optionId);
  await updateInstallation({
    optionId,
    engine: entry.engine,
    method: entry.method,
    variant: {
      displayName: entry.displayName,
      publisher: entry.publisher,
      purpose: entry.purpose,
      technicalName: entry.advancedName,
      dialect: entry.dialect,
    },
    status: "ready",
    installedVersion: entry.pin,
    port: port ?? undefined,
    dataLocation: existing?.dataLocation ?? defaultLocation,
    secretRef: existing?.secretRef,
    createdAt: existing?.createdAt ?? now,
    updatedAt: now,
    lastVerification: {
      ok: true,
      checkedAt: now,
      detail: "Engine connection verified.",
    },
    resources: existing?.resources ?? {},
  });
  await mutateInstallState((state) => {
    state.activeOptionId = optionId;
    for (const inst of state.installations) {
      if (inst.optionId === optionId) {
        inst.status = "ready";
      } else if (
        inst.status === "ready" ||
        inst.status === "installed" ||
        inst.status === "activating" ||
        inst.status === "verifying"
      ) {
        inst.status = "stopped";
      }
    }
  });
}

const DETECT_STAGE: CreateStageSpec = {
  id: "detect",
  label: "Checking environment",
  weight: 1,
};
const START_STAGE: CreateStageSpec = {
  id: "initialize",
  label: "Starting engine",
  weight: 2,
};
const VERIFY_STAGE: CreateStageSpec = {
  id: "verify",
  label: "Verifying connection",
  weight: 1,
};
const FINISH_STAGE: CreateStageSpec = {
  id: "finish",
  label: "Environment ready",
  weight: 1,
};

function installStages(optionId: EngineOptionId): CreateStageSpec[] {
  const entry = catalogEntry(optionId);
  if (entry.method === "driver") {
    return [
      DETECT_STAGE,
      { id: "driver", label: "Downloading SQLite runtime", weight: 4 },
      VERIFY_STAGE,
      FINISH_STAGE,
    ];
  }
  const download: CreateStageSpec = {
    id: "download",
    label: "Downloading package",
    weight: 4,
  };
  const integrity: CreateStageSpec = {
    id: "verify-package",
    label: "Verifying package",
    weight: 1,
  };
  const extract: CreateStageSpec =
    entry.id === "sqlserver"
      ? { id: "package", label: "Installing system package", weight: 3 }
      : { id: "extract", label: "Unpacking package", weight: 2 };
  const driver: CreateStageSpec = {
    id: "driver",
    label: "Installing database driver",
    weight: 2,
  };
  return [
    DETECT_STAGE,
    download,
    integrity,
    extract,
    driver,
    START_STAGE,
    VERIFY_STAGE,
    FINISH_STAGE,
  ];
}

const DRIVER_ADDON_MAP: Partial<Record<EngineOptionId, string>> = {
  sqlite: "com.logixzen.driver-sqlite",
  postgres: "com.logixzen.driver-postgres",
  mysql: "com.logixzen.driver-mysql",
  sqlserver: "com.logixzen.driver-sqlserver",
};

async function uninstallDriverAddonIfPresent(
  optionId: EngineOptionId,
): Promise<void> {
  const driverAddonId = DRIVER_ADDON_MAP[optionId];
  if (driverAddonId !== undefined && addonManager.isInstalled(driverAddonId)) {
    await addonManager.uninstall(driverAddonId, true);
  }
}

async function ensureDriverAddon(
  optionId: EngineOptionId,
  updateProgress: (measure: ProgressMeasure, activity: string) => void,
): Promise<void> {
  const driverAddonId = DRIVER_ADDON_MAP[optionId];
  if (driverAddonId === undefined) return;

  const installed = addonManager.list().find((item) => item.id === driverAddonId);
  if (installed !== undefined) {
    if (!installed.enabled || installed.state !== "active") {
      const activated = await addonManager.setEnabled(driverAddonId, true);
      if (activated.state === "active") return;
    } else {
      return;
    }
  }

  try {
    const catalog = await addonManager.fetchCatalog();
    const entry = catalog.find((item) => item.id === driverAddonId);
    if (entry === undefined) {
      throw new Error(
        `Driver pack "${driverAddonId}" was not found in the add-on catalog.`,
      );
    }
    await addonManager.installFromUrl(
      entry.downloadUrl,
      entry.sha256,
      (progress) => {
        if (progress.determinate && progress.percent !== null) {
          updateProgress(
            {
              determinate: true,
              bytesDone: progress.downloadedBytes,
              bytesTotal: progress.totalBytes,
              percent: progress.percent,
            },
            `Downloading database driver: ${progress.percent}%`,
          );
        } else {
          updateProgress(
            { determinate: false },
            "Installing database driver",
          );
        }
      },
      driverAddonId,
    );
  } catch (error) {
    throw new Error(
      `Could not install required package "${driverAddonId}". Check your internet connection and retry. (${errorMessage(error)})`,
    );
  }
}

function stagesForKind(
  kind: JobKind,
  optionId: EngineOptionId,
): CreateStageSpec[] {
  switch (kind) {
    case "install":
    case "activate":
      return installStages(optionId);
    case "switch":
      return [{ id: "switch", label: "Switching active engine", weight: 1 }];
    case "verify":
      return [{ id: "verify", label: "Testing connection", weight: 1 }];
    case "repair":
      return [{ id: "repair", label: "Repairing engine", weight: 2 }];
    case "uninstall":
      return [{ id: "uninstall", label: "Removing engine", weight: 2 }];
    default:
      return [{ id: "task", label: "Working", weight: 1 }];
  }
}

function localDbInstanceDir(): string {
  if (process.platform !== "win32") return "";
  const localAppData =
    process.env.LOCALAPPDATA || join(homedir(), "AppData", "Local");
  return join(
    localAppData,
    "Microsoft",
    "Microsoft SQL Server Local DB",
    "Instances",
    "LogixZenPractice",
  );
}

function sumDistinctPaths(paths: Array<string | undefined>): number {
  const resolved = Array.from(
    new Set(
      paths
        .filter(
          (value): value is string => value !== undefined && value.length > 0,
        )
        .map((value) => resolve(value)),
    ),
  ).sort((a, b) => a.length - b.length);
  const roots: string[] = [];
  for (const candidate of resolved) {
    if (
      !roots.some(
        (root) =>
          candidate === root ||
          candidate.startsWith(`${root}\\`) ||
          candidate.startsWith(`${root}/`),
      )
    ) {
      roots.push(candidate);
    }
  }
  return roots.reduce((total, target) => total + bytesAt(target), 0);
}

const cachedUsage = new Map<EngineOptionId, EngineStorageUsage>();

async function measureActiveDatabaseBytes(
  optionId: EngineOptionId,
): Promise<number | undefined> {
  if (engineService.activeEngineId() !== optionId) return undefined;
  try {
    const activeDb = await engineService.currentDatabase();
    if (!activeDb) return undefined;
    const escaped = activeDb.replace(/'/g, "''");
    if (optionId === "sqlite") {
      const base = join(sqliteDatabasesDir(), activeDb);
      const total =
        bytesAt(`${base}.db`) +
        bytesAt(`${base}.db-wal`) +
        bytesAt(`${base}.db-shm`);
      return total > 0 ? total : undefined;
    }
    if (optionId === "postgres") {
      const res = await engineService.runSql(
        `SELECT pg_database_size('${escaped}') AS size_bytes;`,
      );
      const val = Number(res[0]?.rows?.[0]?.size_bytes ?? NaN);
      return Number.isFinite(val) && val >= 0 ? val : undefined;
    }
    if (optionId === "mysql") {
      const res = await engineService.runSql(
        `SELECT COALESCE(SUM(data_length + index_length), 0) AS size_bytes FROM information_schema.tables WHERE table_schema = '${escaped}';`,
      );
      const val = Number(res[0]?.rows?.[0]?.size_bytes ?? NaN);
      return Number.isFinite(val) && val >= 0 ? val : undefined;
    }
    if (optionId === "sqlserver") {
      const res = await engineService.runSql(
        `SELECT COALESCE(SUM(CAST(size AS BIGINT)) * 8192, 0) AS size_bytes FROM sys.master_files WHERE DB_NAME(database_id) = '${escaped}';`,
      );
      const val = Number(res[0]?.rows?.[0]?.size_bytes ?? NaN);
      return Number.isFinite(val) && val >= 0 ? val : undefined;
    }
  } catch {
    return undefined;
  }
  return undefined;
}

class SetupService {
  public async getSnapshot(): Promise<BridgeResult<PlatformSnapshot>> {
    try {
      return { ok: true, data: currentSnapshot() };
    } catch (error) {
      return failureResult(
        "unknown",
        `Could not read this computer's details: ${errorMessage(error)}`,
      );
    }
  }

  public async refreshStatus(): Promise<BridgeResult<PlatformSnapshot>> {
    try {
      return { ok: true, data: refreshSnapshot() };
    } catch (error) {
      return failureResult(
        "unknown",
        `Could not refresh system details: ${errorMessage(error)}`,
      );
    }
  }

  public async getCatalog(): Promise<BridgeResult<EngineCatalogEntry[]>> {
    return { ok: true, data: ENGINE_CATALOG };
  }

  public async getCompatibility(): Promise<BridgeResult<EngineOffer[]>> {
    return { ok: true, data: resolveEngineOffers(currentSnapshot()) };
  }

  public async getInstallations(): Promise<BridgeResult<InstallationRecord[]>> {
    const loaded = await loadInstallState();
    return { ok: true, data: loaded.state.installations };
  }

  public async getActiveEngine(): Promise<BridgeResult<EngineOptionId | null>> {
    const loaded = await loadInstallState();
    return { ok: true, data: loaded.state.activeOptionId ?? null };
  }

  public async verifyConnection(
    optionId: EngineOptionId,
  ): Promise<BridgeResult<VerificationResult>> {
    const loaded = await loadInstallState();
    const record = loaded.state.installations.find(
      (item) => item.optionId === optionId,
    );
    if (record === undefined) {
      return failureResult(
        "prerequisite",
        "Engine is not installed. Install it first.",
        ["choose-different-engine"],
      );
    }

    const checkedAt = new Date().toISOString();
    const previousOptionId = engineService.activeEngineId();

    try {
      await engineService.select(optionId);
      const result = await engineService.runSql("SELECT 1 AS ok;");
      const ok =
        result[0]?.error === undefined && (result[0]?.rows.length ?? 0) > 0;
      const verification: VerificationResult = {
        ok,
        checkedAt,
        detail: ok
          ? "Engine connection verified."
          : (result[0]?.error ?? "Engine health check failed."),
      };
      await updateInstallationStatus(
        optionId,
        ok ? "ready" : "needs-repair",
        verification,
      );
      if (ok && previousOptionId === null) {
        await mutateInstallState((state) => {
          state.activeOptionId = optionId;
          for (const inst of state.installations) {
            if (inst.optionId !== optionId && inst.status === "ready") {
              inst.status = "stopped";
            }
          }
        });
      }
      if (previousOptionId !== null && previousOptionId !== optionId) {
        try {
          await engineService.select(previousOptionId);
          if (ok) {
            await updateInstallationStatus(optionId, "stopped");
          }
        } catch {}
      }
      return { ok: true, data: verification };
    } catch (error) {
      const verification: VerificationResult = {
        ok: false,
        checkedAt,
        detail: errorMessage(error),
      };
      await updateInstallationStatus(optionId, "needs-repair", verification);
      if (previousOptionId !== null && previousOptionId !== optionId) {
        try {
          await engineService.select(previousOptionId);
        } catch {}
      }
      return { ok: true, data: verification };
    }
  }

  public async startJob(request: StartJobRequest): Promise<BridgeResult<Job>> {
    if (jobManager.hasActiveJob(request.optionId)) {
      return failureResult(
        "conflict",
        `Another task is already running for ${catalogEntry(request.optionId).displayName}. Wait for it to finish.`,
      );
    }

    const entry = catalogEntry(request.optionId);
    const record = jobManager.createJob({
      optionId: request.optionId,
      engine: entry.engine,
      kind: request.kind,
      stages: stagesForKind(request.kind, request.optionId),
    });

    void jobManager.scheduleJob(record, (context) =>
      this.runJob(request, record, context),
    );

    return { ok: true, data: record.job };
  }

  private async runJob(
    request: StartJobRequest,
    record: JobRecord,
    context: StageExecutionContext,
  ): Promise<void> {
    const optionId = request.optionId;
    const entry = catalogEntry(optionId);

    if (request.kind === "install" || request.kind === "activate") {
      await this.installNative(optionId, context, record);
      return;
    }

    if (request.kind === "switch") {
      jobManager.setStage(record, 0);
      context.updateProgress(
        { determinate: false },
        `Starting ${entry.displayName}`,
      );
      await engineService.select(optionId);
      await updateInstallationStatus(optionId, "ready");
      await mutateInstallState((state) => {
        state.activeOptionId = optionId;
        for (const inst of state.installations) {
          if (inst.optionId === optionId) {
            inst.status = "ready";
          } else if (
            inst.status === "ready" ||
            inst.status === "installed" ||
            inst.status === "activating" ||
            inst.status === "verifying"
          ) {
            inst.status = "stopped";
          }
        }
      });
      return;
    }

    if (request.kind === "verify") {
      jobManager.setStage(record, 0);
      context.updateProgress({ determinate: false }, "Testing connection");
      const verification = await this.verifyConnection(optionId);
      if (!verification.ok) {
        throw new Error(verification.failure.cause);
      }
      if (!verification.data.ok) {
        throw new Error(verification.data.detail ?? "Verification failed.");
      }
      return;
    }

    if (request.kind === "repair") {
      jobManager.setStage(record, 0);
      context.updateProgress({ determinate: false }, "Repairing engine");
      await engineService.stop();
      await engineService.install(optionId);
      await engineService.select(optionId);
      const result = await engineService.runSql("SELECT 1 AS ok;");
      if (result[0]?.error !== undefined) {
        throw new Error(result[0].error);
      }
      await recordReady(optionId);
      return;
    }

    if (request.kind === "uninstall") {
      jobManager.setStage(record, 0);
      context.updateProgress({ determinate: false }, "Removing engine");
      if (engineService.activeEngineId() === optionId) {
        await engineService.detach();
      }
      await uninstallDriverAddonIfPresent(optionId);
      await engineService.removePack(optionId);
      let promotedId: EngineOptionId | undefined;
      await mutateInstallState((state) => {
        state.installations = state.installations.filter(
          (item) => item.optionId !== optionId,
        );
        if (state.activeOptionId === optionId) {
          const next = state.installations[0];
          state.activeOptionId = next?.optionId;
          promotedId = next?.optionId;
          if (next !== undefined && next.status === "stopped") {
            next.status = "ready";
          }
        }
      });
      if (promotedId !== undefined) {
        try {
          await engineService.select(promotedId);
        } catch {}
      }
      return;
    }

    throw new Error(`"${request.kind}" is not available for this engine.`);
  }

  private async installNative(
    optionId: EngineOptionId,
    context: StageExecutionContext,
    record: JobRecord,
  ): Promise<void> {
    const entry = catalogEntry(optionId);
    const stageIds = record.job.stages.map((stage) => stage.id);
    const at = (id: string): number => {
      const index = stageIds.indexOf(id);
      return index >= 0 ? index : 0;
    };
    const move = (id: string, activity: string): void => {
      jobManager.setStage(record, at(id));
      context.updateProgress({ determinate: false }, activity);
    };

    move("detect", "Checking environment");
    await engineService.install(optionId, {
      signal: context.signal,
      onPhase: (phase) => {
        if (phase === "download") move("download", "Downloading package");
        if (phase === "verify") move("verify-package", "Verifying package");
        if (phase === "extract") move("extract", "Unpacking package");
        if (phase === "package") move("package", "Installing system package");
      },
      onProgress: (progress) => {
        if (progress.totalBytes > 0) {
          context.updateProgress(
            {
              determinate: true,
              bytesDone: progress.downloadedBytes,
              bytesTotal: progress.totalBytes,
              percent: progress.percent,
            },
            `Downloading package: ${progress.percent}%`,
          );
        } else {
          const mb = (progress.downloadedBytes / (1024 * 1024)).toFixed(1);
          context.updateProgress(
            { determinate: false },
            `Downloading package: ${mb} MB`,
          );
        }
      },
    });

    if (context.signal.aborted) {
      throw new Error("Install cancelled.");
    }

    move("driver", "Installing database driver");
    await ensureDriverAddon(optionId, context.updateProgress);

    const startIndex = stageIds.indexOf("initialize");
    if (startIndex >= 0) {
      jobManager.setStage(record, startIndex);
      context.updateProgress(
        { determinate: false },
        `Starting ${entry.displayName}`,
      );
    }

    try {
      await engineService.select(optionId);
    } catch (error) {
      throw new Error(
        `${entry.displayName} could not start. ${errorMessage(error)}\nLog: ${logPathFor(optionId)}`,
      );
    }

    move("verify", "Verifying connection");
    const health = await engineService.runSql("SELECT 1 AS ok;");
    if (health[0]?.error !== undefined) {
      throw new Error(health[0].error);
    }

    move("finish", "Finalizing setup");
    await recordReady(optionId);

    jobManager.setStage(record, record.job.stages.length - 1);
    context.updateProgress({ determinate: false }, "Setup complete");
  }

  public async cancelJob(jobId: string): Promise<BridgeResult<Job>> {
    const job = jobManager.cancelJob(jobId);
    if (job === null) {
      return failureResult("prerequisite", "The task is no longer running.");
    }
    return { ok: true, data: job };
  }

  public async resumeJob(jobId: string): Promise<BridgeResult<Job>> {
    const job = jobManager.resumeJob(jobId);
    if (job === null) {
      return failureResult("prerequisite", "The task is not waiting.");
    }
    return { ok: true, data: job };
  }

  public async cleanupJob(jobId: string): Promise<BridgeResult<Job>> {
    const job = await jobManager.cleanupJob(jobId);
    if (job === null) {
      return failureResult("prerequisite", "The task was not found.");
    }
    return { ok: true, data: job };
  }

  public async checkWaitingJob(jobId: string): Promise<BridgeResult<Job>> {
    const job = jobManager.getJob(jobId);
    if (job === null) {
      return failureResult("prerequisite", "The task was not found.");
    }
    if (job.state === "waiting-for-user") {
      jobManager.resumeJob(jobId);
    }
    return { ok: true, data: job };
  }

  public async confirmIrreversible(
    jobId: string,
    proceed: boolean,
  ): Promise<BridgeResult<Job>> {
    const job = jobManager.confirmIrreversible(jobId, proceed);
    if (job === null) {
      return failureResult("prerequisite", "The task was not found.");
    }
    return { ok: true, data: job };
  }

  public async getJob(jobId: string): Promise<BridgeResult<Job | null>> {
    return { ok: true, data: jobManager.getJob(jobId) };
  }

  public async removeData(
    optionId: EngineOptionId,
  ): Promise<BridgeResult<void>> {
    if (engineService.activeEngineId() === optionId) {
      await engineService.detach();
    }
    const loaded = await loadInstallState();
    const record = loaded.state.installations.find(
      (item) => item.optionId === optionId,
    );
    if (record?.secretRef !== undefined) {
      try {
        deleteSecret(record.secretRef);
      } catch {}
    }
    if (optionId === "sqlite") {
      const dbDir = sqliteDatabasesDir();
      if (existsSync(dbDir)) {
        rmSync(dbDir, { recursive: true, force: true });
      }
    }
    await engineService.removeInstance(optionId);
    await uninstallDriverAddonIfPresent(optionId);
    let promotedId: EngineOptionId | undefined;
    await mutateInstallState((state) => {
      state.installations = state.installations.filter(
        (item) => item.optionId !== optionId,
      );
      if (state.activeOptionId === optionId) {
        const next = state.installations[0];
        state.activeOptionId = next?.optionId;
        promotedId = next?.optionId;
        if (next !== undefined && next.status === "stopped") {
          next.status = "ready";
        }
      }
    });
    if (promotedId !== undefined) {
      try {
        await engineService.select(promotedId);
      } catch {}
    }
    return { ok: true, data: undefined };
  }

  public async getStorageUsage(): Promise<
    BridgeResult<Record<string, EngineStorageUsage>>
  > {
    const loaded = await loadInstallState();
    const usage: Record<string, EngineStorageUsage> = {};
    for (const record of loaded.state.installations) {
      if (record.optionId === "sqlite") {
        const dbDir = sqliteDatabasesDir();
        const dbBytes = sqliteDbBytes(dbDir);
        const activeDbBytes = await measureActiveDatabaseBytes("sqlite");
        const dataBytes = sumDistinctPaths([
          dbDir,
          getInstanceDir("sqlite"),
          record.dataLocation,
        ]);
        const entryUsage: EngineStorageUsage = {
          practiceBytes: activeDbBytes ?? (dbBytes > 0 ? dbBytes : undefined),
          dataBytes: dataBytes > 0 ? dataBytes : undefined,
        };
        cachedUsage.set("sqlite", entryUsage);
        usage.sqlite = entryUsage;
        continue;
      }

      const pkg = getPackage(record.optionId);
      const version = record.installedVersion ?? pkg?.version;
      const packDir =
        version !== undefined
          ? getPacksDir(record.optionId, version)
          : undefined;
      const instanceDir = getInstanceDir(record.optionId);
      const dataDir = record.dataLocation ?? getInstanceDataDir(record.optionId);
      const localDbDir =
        record.optionId === "sqlserver" ? localDbInstanceDir() : undefined;
      const driverId = DRIVER_ADDON_MAP[record.optionId];
      const driverPath =
        driverId !== undefined && addonManager.isInstalled(driverId)
          ? addonDir(driverId)
          : undefined;

      const practiceBytes =
        (await measureActiveDatabaseBytes(record.optionId)) ??
        cachedUsage.get(record.optionId)?.practiceBytes;

      const rawDataBytes = sumDistinctPaths([
        instanceDir,
        dataDir,
        packDir,
        localDbDir,
        driverPath,
      ]);
      const dataBytes =
        practiceBytes !== undefined
          ? Math.max(rawDataBytes, practiceBytes)
          : rawDataBytes;

      const entryUsage: EngineStorageUsage = {
        practiceBytes,
        dataBytes: dataBytes > 0 ? dataBytes : undefined,
      };
      cachedUsage.set(record.optionId, entryUsage);
      usage[record.optionId] = entryUsage;
    }
    return { ok: true, data: usage };
  }
}

export const setupService = new SetupService();
export { catalogEntry };
