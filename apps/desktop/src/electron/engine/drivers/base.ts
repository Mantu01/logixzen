import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import type { EngineDialect } from "../../../shared/engines";
import type {
  SqlResult,
  TableInfo,
} from "../../../shared/desktop-api";
import { errorMessage } from "../../../shared/format";
import { stripLeadingComments } from "../../../shared/sql";
import { retrieveSecret } from "../../secrets";

export const DEFAULT_MAX_ROWS = 10000;
export const NO_DATABASE_ERROR =
  "No database selected. Create a database or install a resource pack from Data Hub.";

export interface SqlOptions {
  maxRows?: number;
  timeoutMs?: number;
}

export interface EngineDriver {
  readonly dialect: EngineDialect;
  readonly port?: number;
  connect(): Promise<void>;
  disconnect(): Promise<void>;
  execute(sql: string, options?: SqlOptions): Promise<SqlResult[]>;
  isolatedRun?(setupSql: string, sql: string): Promise<SqlResult[]>;
  initializeDatabase?(
    setupSql?: string,
    name?: string,
    reset?: boolean,
  ): Promise<void>;
  cancel(): Promise<void>;
  getSchema(): Promise<TableInfo[]>;
  listDatabases(): Promise<string[]>;
  useDatabase(name: string): Promise<void>;
  currentDatabase(): string | null;
  healthCheck(): Promise<boolean>;
}

export function emptyResult(
  statementIndex: number,
  started: number,
  error?: string,
  message?: string,
): SqlResult {
  return {
    columns: [],
    rows: [],
    rowsAffected: 0,
    error,
    message,
    statementIndex,
    isSelect: false,
    executionTimeMs: Math.round(performance.now() - started),
  };
}

export function normalizeDbName(name: string): string {
  const cleaned = name
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9_]+/g, "_")
    .replace(/^_+|_+$/g, "");
  if (cleaned.length === 0) {
    throw new Error(`Invalid database name "${name}".`);
  }
  return cleaned;
}

export function isScalarReadOnly(
  statement: string,
  withShowAndExplain = false,
): boolean {
  const upper = stripLeadingComments(statement).trim().toUpperCase();
  if (upper.startsWith("SELECT") || upper.startsWith("VALUES")) {
    return true;
  }
  return (
    withShowAndExplain &&
    (upper.startsWith("SHOW") || upper.startsWith("EXPLAIN"))
  );
}

export function readRuntimePort(configDir: string): number | null {
  try {
    const parsed = JSON.parse(
      readFileSync(join(configDir, "runtime.json"), "utf8"),
    ) as { port?: unknown };
    return typeof parsed.port === "number" ? parsed.port : null;
  } catch {
    return null;
  }
}

export function writeRuntimePort(configDir: string, port: number): void {
  mkdirSync(configDir, { recursive: true, mode: 0o700 });
  writeFileSync(
    join(configDir, "runtime.json"),
    `${JSON.stringify({ port }, null, 2)}\n`,
    { encoding: "utf8", mode: 0o600 },
  );
}

export async function readSecretOrEmpty(key: string): Promise<string> {
  try {
    return (await retrieveSecret(key)) ?? "";
  } catch {
    return "";
  }
}

export async function seedDatabaseIfNeeded(
  driver: EngineDriver,
  setupSql: string | undefined,
  reset: boolean,
): Promise<void> {
  if (setupSql === undefined || setupSql.trim().length === 0) return;
  const current = await driver.getSchema();
  if (reset || current.length === 0) {
    const initResults = await driver.execute(setupSql, {
      maxRows: Number.MAX_SAFE_INTEGER,
    });
    const failed = initResults.find((item) => item.error !== undefined);
    if (failed?.error) {
      throw new Error(failed.error);
    }
  }
}

export async function runIsolatedTempDb<TConn>(opts: {
  connected: boolean;
  label: string;
  setupSql: string;
  sql: string;
  createDb: (tempDb: string) => Promise<void>;
  openConn: (tempDb: string) => Promise<TConn>;
  closeConn: (conn: TConn) => Promise<void>;
  execOnConn: (
    conn: TConn,
    query: string,
    options: SqlOptions,
  ) => Promise<SqlResult[]>;
  dropDb: (tempDb: string) => Promise<void>;
}): Promise<SqlResult[]> {
  if (!opts.connected) {
    throw new Error(`${opts.label} is not connected.`);
  }
  const started = performance.now();
  const tempDb = `logixzen_iso_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`;
  let tempConn: TConn | null = null;
  try {
    await opts.createDb(tempDb);
    tempConn = await opts.openConn(tempDb);
    if (opts.setupSql.trim().length > 0) {
      const setupResults = await opts.execOnConn(tempConn, opts.setupSql, {
        maxRows: Number.MAX_SAFE_INTEGER,
      });
      const setupError = setupResults.find((item) => item.error !== undefined);
      if (setupError?.error) {
        return [emptyResult(0, started, setupError.error)];
      }
    }
    return await opts.execOnConn(tempConn, opts.sql, {
      maxRows: Number.MAX_SAFE_INTEGER,
    });
  } catch (error) {
    return [emptyResult(0, started, errorMessage(error))];
  } finally {
    if (tempConn !== null) {
      try {
        await opts.closeConn(tempConn);
      } catch {}
    }
    try {
      await opts.dropDb(tempDb);
    } catch {}
  }
}
