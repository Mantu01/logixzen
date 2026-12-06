import type {
  EngineId,
  EngineOptionId,
  InstallState,
  InstallStateIssue,
  InstallStateLoad,
  InstallMethod,
  InstallationRecord,
  JobKind,
  LifecycleStatus,
  ProgressMeasure,
  VariantMetadata,
  VerificationResult,
} from "../../shared/engines";
import { getAppDb } from "../app-db";
import { appDbFile } from "../paths";

const SCHEMA_VERSION = 1;

const ENGINE_IDS: EngineId[] = ["sqlite", "postgres", "mysql", "sqlserver"];

const METHODS: InstallMethod[] = [
  "bundled",
  "driver",
  "native",
  "native-windows",
  "native-macos",
];

const STATUSES: LifecycleStatus[] = [
  "not-installed",
  "installing",
  "ready",
  "stopped",
  "needs-repair",
  "failed",
];

const JOB_KINDS: JobKind[] = [
  "install",
  "activate",
  "uninstall",
  "verify",
  "switch",
  "repair",
];

const LEGACY_CONTAINER_ENGINES = new Set([
  "mssql-container",
  "postgres-container",
  "mysql-container",
]);

function emptyState(): InstallState {
  return { schemaVersion: SCHEMA_VERSION, installations: [] };
}

function isObject(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

function text(value: unknown): string | null {
  return typeof value === "string" && value.length > 0 ? value : null;
}

function optionalText(value: unknown): string | undefined {
  return typeof value === "string" && value.length > 0 ? value : undefined;
}

function optionalNumber(value: unknown): number | undefined {
  return typeof value === "number" && Number.isFinite(value)
    ? value
    : undefined;
}

function isLegacyContainerRecord(value: unknown): boolean {
  if (!isObject(value)) return false;
  const engine = text(value.engine);
  const method = text(value.method);
  const optionId = text(value.optionId);
  return (
    method === "container" ||
    (engine !== null && LEGACY_CONTAINER_ENGINES.has(engine)) ||
    (optionId !== null && LEGACY_CONTAINER_ENGINES.has(optionId))
  );
}

function parseVariant(value: unknown): VariantMetadata | null {
  if (!isObject(value)) return null;
  const displayName = text(value.displayName);
  const publisher = text(value.publisher);
  const purpose = text(value.purpose);
  const technicalName = text(value.technicalName);
  const dialect = text(value.dialect);
  if (displayName === null || publisher === null || purpose === null) {
    return null;
  }
  if (technicalName === null || dialect === null) return null;
  const validDialects = ["sqlite", "postgres", "mysql", "tsql"];
  if (!validDialects.includes(dialect)) {
    return null;
  }
  return {
    displayName,
    publisher,
    purpose,
    technicalName,
    dialect: dialect as VariantMetadata["dialect"],
  };
}

function parseRecord(value: unknown): InstallationRecord | null {
  if (!isObject(value)) return null;
  const optionId = text(value.optionId);
  const engine = text(value.engine);
  const method = text(value.method);
  const status = text(value.status);
  const createdAt = text(value.createdAt);
  const updatedAt = text(value.updatedAt);
  if (optionId === null || engine === null || method === null) return null;
  if (status === null || createdAt === null || updatedAt === null) return null;
  if (!ENGINE_IDS.includes(engine as EngineId)) return null;
  if (!METHODS.includes(method as InstallMethod)) return null;
  if (!STATUSES.includes(status as LifecycleStatus)) return null;
  const variant = parseVariant(value.variant);
  if (variant === null) return null;
  const verification = isObject(value.lastVerification)
    ? value.lastVerification
    : null;

  return {
    optionId: optionId as EngineOptionId,
    engine: engine as EngineId,
    method: method as InstallMethod,
    variant,
    status: status as LifecycleStatus,
    installedVersion: optionalText(value.installedVersion),
    port: optionalNumber(value.port),
    dataLocation: optionalText(value.dataLocation),
    secretRef: optionalText(value.secretRef),
    createdAt,
    updatedAt,
    lastVerification:
      verification === null
        ? undefined
        : {
            ok: verification.ok === true,
            checkedAt: optionalText(verification.checkedAt) ?? updatedAt,
            detail: optionalText(verification.detail),
          },
  };
}

function parseDownloadMeasure(value: unknown): ProgressMeasure | undefined {
  if (!isObject(value) || typeof value.determinate !== "boolean") {
    return undefined;
  }
  if (!value.determinate) {
    return { determinate: false };
  }
  const bytesDone = optionalNumber(value.bytesDone);
  const bytesTotal = optionalNumber(value.bytesTotal);
  const percent = optionalNumber(value.percent);
  if (bytesDone === undefined || bytesTotal === undefined || percent === undefined) {
    return undefined;
  }
  return { determinate: true, bytesDone, bytesTotal, percent };
}

function parseState(value: unknown): InstallState | null {
  if (!isObject(value)) return null;
  if (
    typeof value.schemaVersion !== "number" ||
    !Number.isFinite(value.schemaVersion)
  ) {
    return null;
  }
  if (!Array.isArray(value.installations)) return null;
  const installations: InstallationRecord[] = [];
  for (const entry of value.installations) {
    if (isLegacyContainerRecord(entry)) continue;
    const record = parseRecord(entry);
    if (record !== null) installations.push(record);
  }
  const rawActiveOptionId = optionalText(value.activeOptionId);
  const activeOptionId =
    rawActiveOptionId !== undefined &&
    installations.some((item) => item.optionId === rawActiveOptionId)
      ? (rawActiveOptionId as EngineOptionId)
      : installations.find((item) => item.status === "ready")?.optionId;
  const journal = isObject(value.journal) ? value.journal : null;
  const journalOptionId = journal ? text(journal.optionId) : null;
  const rawMeasurements =
    journal && isObject(journal.measurements) ? journal.measurements : null;
  const downloadMeasure = rawMeasurements
    ? parseDownloadMeasure(rawMeasurements.download)
    : undefined;
  const journalEntry =
    journal !== null &&
    text(journal.jobId) !== null &&
    text(journal.kind) !== null &&
    journalOptionId !== null &&
    ENGINE_IDS.includes(journalOptionId as EngineId) &&
    text(journal.startedAt) !== null &&
    JOB_KINDS.includes(journal.kind as JobKind)
      ? {
          jobId: text(journal.jobId) ?? "",
          kind: journal.kind as JobKind,
          optionId: journalOptionId as EngineOptionId,
          startedAt: text(journal.startedAt) ?? "",
          currentStageId: optionalText(journal.currentStageId),
          currentStageIndex: optionalNumber(journal.currentStageIndex),
          stageLabel: optionalText(journal.stageLabel),
          resources: isObject(journal.resources)
            ? {
                files: Array.isArray(journal.resources.files)
                  ? (journal.resources.files.filter(
                      (f) => typeof f === "string",
                    ) as string[])
                  : undefined,
              }
            : undefined,
          measurements:
            downloadMeasure !== undefined ? { download: downloadMeasure } : undefined,
          waitingAction: optionalText(journal.waitingAction),
        }
      : undefined;
  return {
    schemaVersion: value.schemaVersion,
    installations,
    activeOptionId,
    journal: journalEntry,
  };
}

let cachedStatePath: string | null = null;
let cachedStateLoad: InstallStateLoad | null = null;

function readDbState(): { exists: boolean; state: InstallState | null } {
  const db = getAppDb();
  const meta = db
    .prepare(
      "SELECT schema_version, active_option_id, journal_json FROM install_state WHERE id = 1",
    )
    .get() as
    | {
        schema_version?: number;
        active_option_id?: string | null;
        journal_json?: string | null;
      }
    | undefined;
  const rows = db
    .prepare("SELECT data_json FROM engine_installations ORDER BY sort_order ASC")
    .all() as Array<{ data_json?: string }>;
  if (!meta && rows.length === 0) {
    return { exists: false, state: null };
  }
  const parsedInstallations: unknown[] = [];
  for (const row of rows) {
    if (typeof row.data_json === "string") {
      try {
        parsedInstallations.push(JSON.parse(row.data_json));
      } catch {}
    }
  }
  let parsedJournal: unknown;
  if (typeof meta?.journal_json === "string") {
    try {
      parsedJournal = JSON.parse(meta.journal_json);
    } catch {}
  }
  const state = parseState({
    schemaVersion: meta?.schema_version ?? SCHEMA_VERSION,
    activeOptionId: meta?.active_option_id ?? undefined,
    journal: parsedJournal,
    installations: parsedInstallations,
  });
  return { exists: true, state };
}

function persist(state: InstallState): void {
  const db = getAppDb();
  const insertRecord = db.prepare(
    "INSERT INTO engine_installations (option_id, sort_order, data_json) VALUES (?, ?, ?)",
  );
  db.exec("BEGIN");
  try {
    db.prepare(
      "INSERT INTO install_state (id, schema_version, active_option_id, journal_json, updated_at) VALUES (1, ?, ?, ?, ?) ON CONFLICT(id) DO UPDATE SET schema_version = excluded.schema_version, active_option_id = excluded.active_option_id, journal_json = excluded.journal_json, updated_at = excluded.updated_at",
    ).run(
      state.schemaVersion,
      state.activeOptionId ?? null,
      state.journal !== undefined ? JSON.stringify(state.journal) : null,
      Date.now(),
    );
    db.exec("DELETE FROM engine_installations");
    state.installations.forEach((record, index) => {
      insertRecord.run(record.optionId, index, JSON.stringify(record));
    });
    db.exec("COMMIT");
  } catch (error) {
    db.exec("ROLLBACK");
    throw error;
  }
}

export async function loadInstallState(): Promise<InstallStateLoad> {
  const dbPath = appDbFile();
  if (cachedStateLoad !== null && cachedStatePath === dbPath) {
    return cachedStateLoad;
  }
  const issues: InstallStateIssue[] = [];
  const { exists, state: source } = readDbState();
  if (!exists) {
    const empty: InstallStateLoad = {
      state: emptyState(),
      issues,
      readOnly: false,
    };
    cachedStatePath = dbPath;
    cachedStateLoad = empty;
    return empty;
  }
  if (source === null) {
    issues.push("state-corrupt");
    const corrupt: InstallStateLoad = {
      state: emptyState(),
      issues,
      readOnly: false,
    };
    cachedStatePath = dbPath;
    cachedStateLoad = corrupt;
    return corrupt;
  }
  if (source.schemaVersion > SCHEMA_VERSION) {
    issues.push("state-read-only");
  }
  if (source.journal !== undefined) issues.push("journal-interrupted");
  const loaded: InstallStateLoad = {
    state: source,
    issues,
    readOnly: issues.includes("state-read-only"),
  };
  cachedStatePath = dbPath;
  cachedStateLoad = loaded;
  return loaded;
}

let tail: Promise<unknown> = Promise.resolve();

function withInstallLock<T>(task: () => Promise<T> | T): Promise<T> {
  const run = tail.then(task, task);
  tail = run.then(
    () => undefined,
    () => undefined,
  );
  return run;
}

export async function mutateInstallState(
  change: (state: InstallState) => InstallState | void,
): Promise<InstallStateLoad> {
  return withInstallLock(async () => {
    const loaded = await loadInstallState();
    if (loaded.readOnly) return loaded;
    const draft = structuredClone(loaded.state);
    const next = change(draft) ?? draft;
    const finalized: InstallState = { ...next, schemaVersion: SCHEMA_VERSION };
    if (JSON.stringify(loaded.state) !== JSON.stringify(finalized)) {
      persist(finalized);
    }
    const updated: InstallStateLoad = { ...loaded, state: finalized };
    cachedStatePath = appDbFile();
    cachedStateLoad = updated;
    return updated;
  });
}

export async function updateInstallation(
  record: InstallationRecord,
): Promise<InstallStateLoad> {
  return mutateInstallState((state) => {
    const idx = state.installations.findIndex(
      (item) => item.optionId === record.optionId,
    );
    const installations = [...state.installations];
    if (idx >= 0) {
      installations[idx] = record;
    } else {
      installations.push(record);
    }
    return {
      ...state,
      installations,
      activeOptionId: state.activeOptionId ?? record.optionId,
    };
  });
}

export async function updateInstallationStatus(
  optionId: EngineOptionId,
  status: LifecycleStatus,
  verification?: VerificationResult,
): Promise<InstallStateLoad> {
  return mutateInstallState((state) => {
    const now = new Date().toISOString();
    const installations = state.installations.map((item) => {
      if (item.optionId !== optionId) return item;
      return {
        ...item,
        status,
        updatedAt: now,
        lastVerification: verification ?? item.lastVerification,
      };
    });
    return { ...state, installations };
  });
}

export function reconcileActiveStatuses(
  state: InstallState,
  activeOptionId?: EngineOptionId,
  forceActiveReady = false,
): void {
  if (activeOptionId !== undefined) {
    state.activeOptionId = activeOptionId;
  }
  for (const item of state.installations) {
    if (item.optionId === state.activeOptionId) {
      if (forceActiveReady || item.status === "stopped") {
        item.status = "ready";
      }
    } else if (item.status === "ready") {
      item.status = "stopped";
    }
  }
}
