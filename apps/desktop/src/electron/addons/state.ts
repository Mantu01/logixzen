import { getAppDb } from "../app-db";
import type { AddonRecord, AddonStateFile } from "./types";

function emptyState(): AddonStateFile {
  return { schemaVersion: 1, addons: [] };
}

function isObject(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

function sanitizeRecord(raw: unknown): AddonRecord | null {
  if (!isObject(raw)) return null;
  if (
    typeof raw.id !== "string" ||
    typeof raw.name !== "string" ||
    typeof raw.description !== "string" ||
    typeof raw.version !== "string" ||
    (raw.kind !== "feature" && raw.kind !== "driver") ||
    typeof raw.enabled !== "boolean" ||
    (raw.state !== "active" &&
      raw.state !== "disabled" &&
      raw.state !== "failed")
  ) {
    return null;
  }

  return {
    id: raw.id,
    name: raw.name,
    description: raw.description,
    version: raw.version,
    kind: raw.kind,
    enabled: raw.enabled,
    state: raw.state,
    error: typeof raw.error === "string" ? raw.error : undefined,
    slots: Array.isArray(raw.slots)
      ? (raw.slots.filter((s) => typeof s === "string") as AddonRecord["slots"])
      : [],
    permissions: Array.isArray(raw.permissions)
      ? (raw.permissions.filter(
          (p) => typeof p === "string",
        ) as AddonRecord["permissions"])
      : [],
    renderer: typeof raw.renderer === "string" ? raw.renderer : undefined,
    styles: Array.isArray(raw.styles)
      ? raw.styles.filter((s): s is string => typeof s === "string")
      : [],
    installedAt:
      typeof raw.installedAt === "string"
        ? raw.installedAt
        : new Date().toISOString(),
    updatedAt:
      typeof raw.updatedAt === "string"
        ? raw.updatedAt
        : new Date().toISOString(),
    bytesOnDisk:
      typeof raw.bytesOnDisk === "number" && Number.isFinite(raw.bytesOnDisk)
        ? raw.bytesOnDisk
        : 0,
  };
}

export function loadAddonsState(): AddonStateFile {
  try {
    const rows = getAppDb()
      .prepare("SELECT data_json FROM addons_state ORDER BY sort_order ASC")
      .all() as Array<{ data_json?: string }>;
    const addons = rows
      .map((row) => {
        if (typeof row.data_json !== "string") return null;
        try {
          return sanitizeRecord(JSON.parse(row.data_json));
        } catch {
          return null;
        }
      })
      .filter((item): item is AddonRecord => item !== null);
    return { schemaVersion: 1, addons };
  } catch {
    return emptyState();
  }
}

function saveAddonsState(state: AddonStateFile): void {
  const db = getAppDb();
  const insert = db.prepare(
    "INSERT INTO addons_state (id, data_json, sort_order) VALUES (?, ?, ?)",
  );
  db.exec("BEGIN");
  try {
    db.exec("DELETE FROM addons_state");
    state.addons.forEach((addon, index) => {
      insert.run(addon.id, JSON.stringify(addon), index);
    });
    db.exec("COMMIT");
  } catch (error) {
    db.exec("ROLLBACK");
    throw error;
  }
}

export function mutateAddonsState(
  updater: (state: AddonStateFile) => void,
): AddonStateFile {
  const state = loadAddonsState();
  updater(state);
  saveAddonsState(state);
  return state;
}

export function loadPendingDeletions(): string[] {
  try {
    const rows = getAppDb()
      .prepare("SELECT path FROM pending_deletions")
      .all() as Array<{ path?: string }>;
    return rows
      .map((row) => row.path)
      .filter((item): item is string => typeof item === "string");
  } catch {
    return [];
  }
}

export function savePendingDeletions(paths: string[]): void {
  const db = getAppDb();
  const insert = db.prepare(
    "INSERT OR IGNORE INTO pending_deletions (path) VALUES (?)",
  );
  db.exec("BEGIN");
  try {
    db.exec("DELETE FROM pending_deletions");
    for (const filePath of paths) {
      if (typeof filePath === "string" && filePath.length > 0) {
        insert.run(filePath);
      }
    }
    db.exec("COMMIT");
  } catch (error) {
    db.exec("ROLLBACK");
    throw error;
  }
}
