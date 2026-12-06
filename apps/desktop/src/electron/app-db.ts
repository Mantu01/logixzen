import { DatabaseSync } from "node:sqlite";
import { existsSync, mkdirSync, readFileSync, rmSync } from "node:fs";
import { dirname } from "node:path";
import { addonsStateFile, pendingDeletionsFile } from "./addons/paths";
import {
  appDbFile,
  legacySecretsFile,
  legacyStorageFile,
  stateBackupFile,
  stateFile,
} from "./paths";

let cachedPath: string | null = null;
let cachedDb: DatabaseSync | null = null;
const migratedPaths = new Set<string>();

function escapeLikePrefix(prefix: string): string {
  return `${prefix.replace(/[\\%_]/g, "\\$&")}%`;
}

function readLegacyJsonRecord(filePath: string): Record<string, string> | null {
  if (!existsSync(filePath)) return null;
  try {
    const parsed: unknown = JSON.parse(readFileSync(filePath, "utf8"));
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
      return null;
    }
    const out: Record<string, string> = {};
    for (const [key, value] of Object.entries(parsed)) {
      if (typeof value === "string") {
        out[key] = value;
      }
    }
    return out;
  } catch {
    return null;
  }
}

function removeLegacyFile(filePath: string): void {
  try {
    if (existsSync(filePath)) rmSync(filePath, { force: true });
  } catch {}
}

function runOneTimeMigration(db: DatabaseSync, dbPath: string): void {
  if (migratedPaths.has(dbPath)) return;
  migratedPaths.add(dbPath);

  const storagePath = legacyStorageFile();
  const legacyKv = readLegacyJsonRecord(storagePath);
  if (legacyKv) {
    const upsertKv = db.prepare(
      "INSERT INTO kv (key, value, updated_at) VALUES (?, ?, ?) ON CONFLICT(key) DO NOTHING",
    );
    const now = Date.now();
    db.exec("BEGIN");
    try {
      for (const [key, value] of Object.entries(legacyKv)) {
        upsertKv.run(key, value, now);
      }
      db.exec("COMMIT");
      removeLegacyFile(storagePath);
    } catch {
      db.exec("ROLLBACK");
    }
  }

  const secretsPath = legacySecretsFile();
  const legacySecrets = readLegacyJsonRecord(secretsPath);
  if (legacySecrets) {
    const upsertSecret = db.prepare(
      "INSERT INTO secrets (key, value, updated_at) VALUES (?, ?, ?) ON CONFLICT(key) DO NOTHING",
    );
    const now = Date.now();
    db.exec("BEGIN");
    try {
      for (const [key, value] of Object.entries(legacySecrets)) {
        upsertSecret.run(key, value, now);
      }
      db.exec("COMMIT");
      removeLegacyFile(secretsPath);
    } catch {
      db.exec("ROLLBACK");
    }
  }

  const installPath = stateFile();
  const backupPath = stateBackupFile();
  const existingInstall = db
    .prepare("SELECT id FROM install_state WHERE id = 1")
    .get();
  if (!existingInstall && (existsSync(installPath) || existsSync(backupPath))) {
    const rawText = existsSync(installPath)
      ? readFileSync(installPath, "utf8")
      : readFileSync(backupPath, "utf8");
    try {
      const parsed = JSON.parse(rawText) as {
        schemaVersion?: number;
        activeOptionId?: string;
        journal?: unknown;
        installations?: Array<{ optionId?: string }>;
      };
      if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) {
        db.exec("BEGIN");
        try {
          db.prepare(
            "INSERT INTO install_state (id, schema_version, active_option_id, journal_json, updated_at) VALUES (1, ?, ?, ?, ?)",
          ).run(
            typeof parsed.schemaVersion === "number" ? parsed.schemaVersion : 1,
            typeof parsed.activeOptionId === "string"
              ? parsed.activeOptionId
              : null,
            parsed.journal !== undefined ? JSON.stringify(parsed.journal) : null,
            Date.now(),
          );
          const ins = db.prepare(
            "INSERT OR REPLACE INTO engine_installations (option_id, sort_order, data_json) VALUES (?, ?, ?)",
          );
          const list = Array.isArray(parsed.installations)
            ? parsed.installations
            : [];
          list.forEach((item, index) => {
            if (item && typeof item.optionId === "string") {
              ins.run(item.optionId, index, JSON.stringify(item));
            }
          });
          db.exec("COMMIT");
          removeLegacyFile(installPath);
          removeLegacyFile(backupPath);
        } catch {
          db.exec("ROLLBACK");
        }
      }
    } catch {}
  }

  const addonStatePath = addonsStateFile();
  const addonCountRow = db
    .prepare("SELECT COUNT(*) AS count FROM addons_state")
    .get() as { count?: number } | undefined;
  if ((addonCountRow?.count ?? 0) === 0 && existsSync(addonStatePath)) {
    try {
      const parsed = JSON.parse(readFileSync(addonStatePath, "utf8")) as {
        addons?: Array<{ id?: string }>;
      };
      if (parsed && Array.isArray(parsed.addons)) {
        const ins = db.prepare(
          "INSERT OR REPLACE INTO addons_state (id, data_json, sort_order) VALUES (?, ?, ?)",
        );
        db.exec("BEGIN");
        try {
          parsed.addons.forEach((item, index) => {
            if (item && typeof item.id === "string") {
              ins.run(item.id, JSON.stringify(item), index);
            }
          });
          db.exec("COMMIT");
          removeLegacyFile(addonStatePath);
        } catch {
          db.exec("ROLLBACK");
        }
      }
    } catch {}
  }

  const pendingPath = pendingDeletionsFile();
  if (existsSync(pendingPath)) {
    try {
      const parsed: unknown = JSON.parse(readFileSync(pendingPath, "utf8"));
      if (Array.isArray(parsed)) {
        const ins = db.prepare(
          "INSERT OR IGNORE INTO pending_deletions (path) VALUES (?)",
        );
        db.exec("BEGIN");
        try {
          for (const item of parsed) {
            if (typeof item === "string" && item.length > 0) ins.run(item);
          }
          db.exec("COMMIT");
          removeLegacyFile(pendingPath);
        } catch {
          db.exec("ROLLBACK");
        }
      }
    } catch {}
  }
}

export function getAppDb(): DatabaseSync {
  const targetPath = appDbFile();
  if (cachedDb !== null && cachedPath === targetPath) {
    return cachedDb;
  }
  closeAppDb();
  mkdirSync(dirname(targetPath), { recursive: true, mode: 0o700 });
  const db = new DatabaseSync(targetPath);
  db.exec(`
    PRAGMA journal_mode = WAL;
    PRAGMA synchronous = NORMAL;
    PRAGMA foreign_keys = ON;
    PRAGMA busy_timeout = 5000;
    PRAGMA temp_store = MEMORY;

    CREATE TABLE IF NOT EXISTS kv (
      key TEXT PRIMARY KEY,
      value TEXT NOT NULL,
      updated_at INTEGER NOT NULL
    );

    CREATE TABLE IF NOT EXISTS secrets (
      key TEXT PRIMARY KEY,
      value TEXT NOT NULL,
      updated_at INTEGER NOT NULL
    );

    CREATE TABLE IF NOT EXISTS install_state (
      id INTEGER PRIMARY KEY CHECK (id = 1),
      schema_version INTEGER NOT NULL,
      active_option_id TEXT,
      journal_json TEXT,
      updated_at INTEGER NOT NULL
    );

    CREATE TABLE IF NOT EXISTS engine_installations (
      option_id TEXT PRIMARY KEY,
      sort_order INTEGER NOT NULL,
      data_json TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS addons_state (
      id TEXT PRIMARY KEY,
      data_json TEXT NOT NULL,
      sort_order INTEGER NOT NULL
    );

    CREATE TABLE IF NOT EXISTS pending_deletions (
      path TEXT PRIMARY KEY
    );
  `);
  cachedDb = db;
  cachedPath = targetPath;
  runOneTimeMigration(db, targetPath);
  return db;
}

export function closeAppDb(): void {
  if (cachedDb === null) return;
  try {
    cachedDb.exec("PRAGMA wal_checkpoint(TRUNCATE);");
  } catch {}
  try {
    cachedDb.close();
  } catch {}
  cachedDb = null;
  cachedPath = null;
}

export function kvGet(key: string): string | null {
  const row = getAppDb()
    .prepare("SELECT value FROM kv WHERE key = ?")
    .get(key) as { value?: string } | undefined;
  return typeof row?.value === "string" ? row.value : null;
}

export function kvSet(key: string, value: string): void {
  getAppDb()
    .prepare(
      "INSERT INTO kv (key, value, updated_at) VALUES (?, ?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at",
    )
    .run(key, value, Date.now());
}

export function kvDelete(key: string): void {
  getAppDb().prepare("DELETE FROM kv WHERE key = ?").run(key);
}

export function kvDeletePrefix(prefix: string): void {
  getAppDb()
    .prepare("DELETE FROM kv WHERE key LIKE ? ESCAPE '\\'")
    .run(escapeLikePrefix(prefix));
}

export function kvListPrefix(prefix: string): Record<string, string> {
  const rows = getAppDb()
    .prepare(
      "SELECT key, value FROM kv WHERE key LIKE ? ESCAPE '\\' AND LENGTH(value) < 65536",
    )
    .all(escapeLikePrefix(prefix)) as Array<{ key?: string; value?: string }>;
  const result: Record<string, string> = {};
  for (const row of rows) {
    if (typeof row.key === "string" && typeof row.value === "string") {
      result[row.key] = row.value;
    }
  }
  return result;
}

export function secretGet(key: string): string | null {
  const row = getAppDb()
    .prepare("SELECT value FROM secrets WHERE key = ?")
    .get(key) as { value?: string } | undefined;
  return typeof row?.value === "string" ? row.value : null;
}

export function secretSet(key: string, value: string): void {
  getAppDb()
    .prepare(
      "INSERT INTO secrets (key, value, updated_at) VALUES (?, ?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at",
    )
    .run(key, value, Date.now());
}

export function secretDelete(key: string): void {
  getAppDb().prepare("DELETE FROM secrets WHERE key = ?").run(key);
}

export function secretDeletePrefix(prefix: string): void {
  getAppDb()
    .prepare("DELETE FROM secrets WHERE key LIKE ? ESCAPE '\\'")
    .run(escapeLikePrefix(prefix));
}
