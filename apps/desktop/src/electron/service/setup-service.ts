import { existsSync, mkdirSync, readdirSync, rmSync, statSync } from "node:fs";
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
import { deleteSecret, deleteSecretPrefix } from "../secrets";
import {
  loadInstallState,
  mutateInstallState,
  reconcileActiveStatuses,
  updateInstallation,
  updateInstallationStatus,
} from "../state/store";
import { engineService } from "../engine/service";
import { SqlServerDriver } from "../engine/drivers/sqlserver";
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
  });
  await mutateInstallState((state) => {
    reconcileActiveStatuses(state, optionId, true);
  });
}

const DETECT_STAGE: CreateStageSpec = {
  id: "detect",
  label: "Checking environment",
};
const START_STAGE: CreateStageSpec = {
  id: "initialize",
  label: "Starting engine",
};
const VERIFY_STAGE: CreateStageSpec = {
  id: "verify",
  label: "Verifying connection",
};
const FINISH_STAGE: CreateStageSpec = {
  id: "finish",
  label: "Environment ready",
};

function installStages(optionId: EngineOptionId): CreateStageSpec[] {
  const entry = catalogEntry(optionId);
  if (entry.method === "driver" || entry.method === "bundled") {
    return [
      DETECT_STAGE,
      { id: "driver", label: "Preparing SQLite runtime" },
      VERIFY_STAGE,
      FINISH_STAGE,
    ];
  }
  const download: CreateStageSpec = {
    id: "download",
    label: "Downloading package",
  };
  const integrity: CreateStageSpec = {
    id: "verify-package",
    label: "Verifying package",
  };
  const extract: CreateStageSpec =
    entry.id === "sqlserver"
      ? { id: "package", label: "Installing system package" }
      : { id: "extract", label: "Unpacking package" };
  const driver: CreateStageSpec = {
    id: "driver",
    label: "Installing database driver",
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
      return [{ id: "switch", label: "Switching active engine" }];
    case "verify":
      return [{ id: "verify", label: "Testing connection" }];
    case "repair":
      return [{ id: "repair", label: "Repairing engine" }];
    case "uninstall":
      return [{ id: "uninstall", label: "Removing engine" }];
    default:
      return [{ id: "task", label: "Working" }];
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
  private opTail: Promise<unknown> = Promise.resolve();

  private withOperationLock<T>(task: () => Promise<T>): Promise<T> {
    const run = this.opTail.then(task, task);
    this.opTail = run.then(
      () => undefined,
      () => undefined,
    );
    return run;
  }

  public async getSnapshot(): Promise<BridgeResult<PlatformSnapshot>> {
    try {
      return { ok: true, data: await currentSnapshot() };
    } catch (error) {
      return failureResult(
        "unknown",
        `Could not read this computer's details: ${errorMessage(error)}`,
      );
    }
  }

  public async refreshStatus(): Promise<BridgeResult<PlatformSnapshot>> {
    try {
      return { ok: true, data: await refreshSnapshot() };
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
    return { ok: true, data: resolveEngineOffers(await currentSnapshot()) };
  }

  public async getInstallations(): Promise<BridgeResult<InstallationRecord[]>> {
    const loaded = await loadInstallState();
    return { ok: true, data: loaded.state.installations };
  }

  public async getActiveEngine(): Promise<BridgeResult<EngineOptionId | null>> {
    const loaded = await loadInstallState();
    return { ok: true, data: loaded.state.activeOptionId ?? null };
  }

  public verifyConnection(
    optionId: EngineOptionId,
  ): Promise<BridgeResult<VerificationResult>> {
    return this.withOperationLock(async () => {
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
      const switchingAway =
        previousOptionId !== null && previousOptionId !== optionId;
      const previousDb = switchingAway
        ? await engineService.currentDatabase().catch(() => null)
        : null;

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
          ok ? (switchingAway ? "stopped" : "ready") : "needs-repair",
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
        if (switchingAway) {
          try {
            await engineService.select(previousOptionId);
            if (previousDb) {
              await engineService.useDatabase(previousDb);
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
        if (switchingAway) {
          try {
            await engineService.select(previousOptionId);
            if (previousDb) {
              await engineService.useDatabase(previousDb);
            }
          } catch {}
        }
        return { ok: true, data: verification };
      }
    });
  }

  public async startJob(request: StartJobRequest): Promise<BridgeResult<Job>> {
    if (jobManager.hasActiveJob(request.optionId)) {
      return failureResult(
        "conflict",
        `Another task is already running for ${catalogEntry(request.optionId).displayName}. Wait for it to finish.`,
      );
    }

    const entry = catalogEntry(request.optionId);
    if (request.kind === "uninstall" && entry.bundled) {
      return failureResult(
        "conflict",
        `${entry.displayName} is bundled with LogixZen and cannot be uninstalled.`,
      );
    }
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
        reconcileActiveStatuses(state, optionId, true);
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
      if (entry.bundled) {
        throw new Error(
          `${entry.displayName} is bundled with LogixZen and cannot be uninstalled.`,
        );
      }
      jobManager.setStage(record, 0);
      context.updateProgress({ determinate: false }, "Removing engine");
      await this.withOperationLock(() =>
        this.removeInstallationAndPromote(optionId, "pack"),
      );
      return;
    }

    throw new Error(`"${request.kind}" is not available for this engine.`);
  }

  private async removeInstallationAndPromote(
    optionId: EngineOptionId,
    scope: "pack" | "data",
  ): Promise<void> {
    const entry = catalogEntry(optionId);
    const wasActive = engineService.activeEngineId() === optionId;
    if (entry.bundled && scope === "pack") {
      throw new Error(
        `${entry.displayName} is bundled with LogixZen and cannot be uninstalled.`,
      );
    }
    if (wasActive) {
      await engineService.detach();
    }
    if (scope === "data") {
      const loaded = await loadInstallState();
      const record = loaded.state.installations.find(
        (item) => item.optionId === optionId,
      );
      if (record?.secretRef !== undefined) {
        try {
          deleteSecret(record.secretRef);
        } catch {}
      }
      try {
        deleteSecretPrefix(`engine:${optionId}:`);
      } catch {}
      if (optionId === "sqlite") {
        const dbDir = sqliteDatabasesDir();
        if (existsSync(dbDir)) {
          rmSync(dbDir, { recursive: true, force: true });
        }
        mkdirSync(dbDir, { recursive: true, mode: 0o700 });
        if (wasActive) {
          try {
            await engineService.select("sqlite");
          } catch {}
        }
        return;
      }
      if (optionId === "sqlserver") {
        try {
          await SqlServerDriver.deletePracticeInstance();
        } catch {}
      }
      await engineService.removeInstance(optionId);
      await engineService.removePack(optionId);
      await uninstallDriverAddonIfPresent(optionId);
    } else {
      await uninstallDriverAddonIfPresent(optionId);
      await engineService.removePack(optionId);
    }
    let promotedId: EngineOptionId | undefined;
    await mutateInstallState((state) => {
      state.installations = state.installations.filter(
        (item) => item.optionId !== optionId,
      );
      if (state.activeOptionId === optionId) {
        const next =
          state.installations.find((item) => item.optionId === "sqlite") ??
          state.installations[0];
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

  private jobResult(job: Job | null, cause: string): BridgeResult<Job> {
    return job === null
      ? failureResult("prerequisite", cause)
      : { ok: true, data: job };
  }

  public async cancelJob(jobId: string): Promise<BridgeResult<Job>> {
    return this.jobResult(
      jobManager.cancelJob(jobId),
      "The task is no longer running.",
    );
  }

  public async cleanupJob(jobId: string): Promise<BridgeResult<Job>> {
    return this.jobResult(
      await jobManager.cleanupJob(jobId),
      "The task was not found.",
    );
  }

  public async checkWaitingJob(jobId: string): Promise<BridgeResult<Job>> {
    return this.jobResult(
      jobManager.getJob(jobId),
      "The task was not found.",
    );
  }

  public async confirmIrreversible(
    jobId: string,
    proceed: boolean,
  ): Promise<BridgeResult<Job>> {
    return this.jobResult(
      jobManager.confirmIrreversible(jobId, proceed),
      "The task was not found.",
    );
  }

  public async getJob(jobId: string): Promise<BridgeResult<Job | null>> {
    return { ok: true, data: jobManager.getJob(jobId) };
  }

  public removeData(optionId: EngineOptionId): Promise<BridgeResult<void>> {
    return this.withOperationLock(async () => {
      await this.removeInstallationAndPromote(optionId, "data");
      return { ok: true, data: undefined };
    });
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
        usage.sqlite = {
          practiceBytes: activeDbBytes ?? (dbBytes > 0 ? dbBytes : undefined),
          dataBytes: dataBytes > 0 ? dataBytes : undefined,
        };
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

      const practiceBytes = await measureActiveDatabaseBytes(record.optionId);
      const rawDataBytes = sumDistinctPaths([
        instanceDir,
        dataDir,
        packDir,
        localDbDir,
        driverPath,
      ]);

      usage[record.optionId] = {
        practiceBytes,
        dataBytes: rawDataBytes > 0 ? rawDataBytes : undefined,
      };
    }
    return { ok: true, data: usage };
  }
}

export const setupService = new SetupService();
