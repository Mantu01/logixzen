import { execFile } from "node:child_process";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import type { EngineDialect } from "../../../shared/engines";
import type {
  SqlResult,
  TableInfo,
} from "../../../shared/desktop-api";
import { errorMessage } from "../../../shared/format";
import {
  parseConnectStatement,
  parseCreateDatabase,
  parseDropDatabase,
  parseUseStatement,
  splitScript,
  stripLeadingComments,
} from "../../../shared/sql";
import { addonManager } from "../../addons/manager";
import { retrieveSecret } from "../../secrets";

export const DEFAULT_MAX_ROWS = 10000;
export const NO_DATABASE_ERROR =
  "No database selected. Create a database or install a resource pack from Data Hub.";

export function loadDriverModule<T>(addonId: string): T {
  return addonManager
    .resolveDriverModule<{ load: () => T }>(addonId)
    .load();
}

export async function loadDriverModuleAsync<T>(addonId: string): Promise<T> {
  const entry = await addonManager.ensureDriverModule<{ load: () => T }>(addonId);
  return entry.load();
}

export async function pushStatementResult(
  results: SqlResult[],
  started: number,
  action: () => Promise<string> | string,
): Promise<void> {
  try {
    const message = await action();
    results.push(emptyResult(results.length, started, undefined, message));
  } catch (error) {
    results.push(emptyResult(results.length, started, errorMessage(error)));
  }
}

export function runPackageBinary(
  executable: string,
  args: string[],
  label: string,
  options?: { cwd?: string; timeoutMs?: number },
): Promise<{ stdout: string; stderr: string }> {
  return new Promise((resolve, reject) => {
    execFile(
      executable,
      args,
      {
        windowsHide: true,
        timeout: options?.timeoutMs ?? 300000,
        cwd: options?.cwd,
        env: process.env,
      },
      (error, stdout, stderr) => {
        if (error) {
          reject(
            new Error(
              `${label} failed: ${(stderr || stdout || error.message).trim()}`,
            ),
          );
          return;
        }
        resolve({ stdout, stderr });
      },
    );
  });
}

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
  initializeDatabase(
    setupSql?: string,
    name?: string,
    reset?: boolean,
  ): Promise<void>;
  getSchema(): Promise<TableInfo[]>;
  listDatabases(): Promise<string[]>;
  useDatabase(name: string): Promise<void>;
  currentDatabase(): string | null;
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

export function pushGrouped<K, V>(map: Map<K, V[]>, key: K, item: V): void {
  let list = map.get(key);
  if (!list) {
    list = [];
    map.set(key, list);
  }
  list.push(item);
}

export function makeTableInfo(
  name: string,
  columns: TableInfo["columns"],
  foreignKeys: TableInfo["foreignKeys"],
): TableInfo {
  const primary = columns.filter((column) => column.primaryKey).map((column) => column.name);
  return {
    name,
    columns,
    sampleRows: [],
    primaryKey: primary.length > 0 ? primary : undefined,
    foreignKeys,
  };
}

export function buildTableInfos(
  tableNames: string[],
  colsByTable: Map<string, TableInfo["columns"]>,
  fkByTable: Map<string, TableInfo["foreignKeys"]>,
): TableInfo[] {
  return tableNames.map((name) =>
    makeTableInfo(name, colsByTable.get(name) ?? [], fkByTable.get(name) ?? []),
  );
}

export function resolveInitDbName(
  name: string | undefined,
  currentDb: string | null,
): string {
  const target = name?.trim() || currentDb;
  if (!target) throw new Error(NO_DATABASE_ERROR);
  return normalizeDbName(target);
}

export async function handleDbControlStatement(
  statement: string,
  opts: {
    hasAdmin: boolean;
    hasSession: () => boolean;
    currentDatabase: () => string | null;
    results: SqlResult[];
    started: number;
    rejectUseError?: (target: string) => string;
    parseConnect?: boolean;
    useDatabase: (name: string) => Promise<void>;
    createDatabase: (
      dbName: string,
      created: { ifClause: boolean; tail: string },
    ) => Promise<void>;
    dropDatabase: (
      dbName: string,
      dropped: { ifClause: boolean; tail: string },
    ) => Promise<void>;
    validateDrop?: (dbName: string) => string | null;
    closeSession: () => Promise<void>;
    allowWithoutSession?: (stmt: string) => boolean;
  },
): Promise<boolean> {
  if (opts.rejectUseError !== undefined) {
    const invalidUse = parseUseStatement(statement);
    if (invalidUse !== null) {
      opts.results.push(
        emptyResult(opts.results.length, opts.started, opts.rejectUseError(invalidUse)),
      );
      return true;
    }
  } else {
    const useTarget = parseUseStatement(statement);
    if (useTarget !== null) {
      await pushStatementResult(opts.results, opts.started, async () => {
        await opts.useDatabase(useTarget);
        return `Switched database to "${useTarget}".`;
      });
      return true;
    }
  }

  if (opts.parseConnect) {
    const connectTarget = parseConnectStatement(statement);
    if (connectTarget !== null) {
      await pushStatementResult(opts.results, opts.started, async () => {
        await opts.useDatabase(connectTarget);
        return `Switched database to "${connectTarget}".`;
      });
      return true;
    }
  }

  const created = parseCreateDatabase(statement);
  if (created !== null && opts.hasAdmin) {
    await pushStatementResult(opts.results, opts.started, async () => {
      if (created.tail.includes(";")) {
        throw new Error("Invalid trailing clause in CREATE DATABASE.");
      }
      const dbName = normalizeDbName(created.name);
      await opts.createDatabase(dbName, created);
      if (!opts.hasSession()) {
        await opts.useDatabase(dbName);
      }
      return `Database "${dbName}" created.`;
    });
    return true;
  }

  const dropped = parseDropDatabase(statement);
  if (dropped !== null && opts.hasAdmin) {
    await pushStatementResult(opts.results, opts.started, async () => {
      if (dropped.tail.includes(";")) {
        throw new Error("Invalid trailing clause in DROP DATABASE.");
      }
      const dbName = normalizeDbName(dropped.name);
      const dropErr = opts.validateDrop?.(dbName) ?? null;
      if (dropErr !== null) throw new Error(dropErr);
      if (opts.currentDatabase()?.toLowerCase() === dbName.toLowerCase()) {
        await opts.closeSession();
      }
      await opts.dropDatabase(dbName, dropped);
      return `Database "${dbName}" removed.`;
    });
    return true;
  }

  const allowed = opts.allowWithoutSession?.(statement) ?? isScalarReadOnly(statement, true);
  if (!opts.hasSession() && !allowed) {
    opts.results.push(emptyResult(opts.results.length, opts.started, NO_DATABASE_ERROR));
    return true;
  }
  return false;
}

export function addGroupedSet<K, V>(map: Map<K, Set<V>>, key: K, item: V): void {
  let set = map.get(key);
  if (!set) {
    set = new Set<V>();
    map.set(key, set);
  }
  set.add(item);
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

export abstract class ServerDriverBase<TConn> implements EngineDriver {
  abstract readonly dialect: EngineDialect;
  protected abstract readonly engineLabel: string;
  protected admin: TConn | null = null;
  protected session: TConn | null = null;
  protected database: string | null = null;

  protected useCancelTimer = false;
  protected rejectUseError?: (target: string) => string;
  protected parseConnect = false;

  abstract connect(): Promise<void>;
  abstract getSchema(): Promise<TableInfo[]>;
  abstract listDatabases(): Promise<string[]>;
  abstract useDatabase(name: string): Promise<void>;

  protected abstract closeConn(conn: TConn): Promise<void>;
  protected abstract execStatement(
    conn: TConn,
    statement: string,
    maxRows: number,
    started: number,
    options?: SqlOptions,
  ): Promise<SqlResult[]>;
  protected abstract createControlDb(
    dbName: string,
    created: { ifClause: boolean; tail: string },
  ): Promise<void>;
  protected abstract dropControlDb(
    dbName: string,
    dropped: { ifClause: boolean; tail: string },
  ): Promise<void>;
  protected abstract openTempConn(tempDb: string): Promise<TConn>;
  protected abstract createTempDb(tempDb: string): Promise<void>;
  protected abstract dropTempDb(tempDb: string): Promise<void>;
  protected abstract ensureInitDb(dbName: string): Promise<void>;

  protected abstract validateDropDb(dbName: string): string | null;

  protected readonly protectedInitDb: string | null = null;

  protected allowWithoutSession(statement: string): boolean {
    return isScalarReadOnly(statement, true);
  }

  protected async cancelActive(): Promise<void> {}

  protected async detectActiveDatabase(): Promise<string | null> {
    return this.database;
  }

  protected async beforeDisconnectAdmin(): Promise<void> {}

  protected async afterDisconnect(): Promise<void> {}

  public currentDatabase(): string | null {
    return this.database;
  }

  protected async closeSession(): Promise<void> {
    if (this.session !== null) {
      try {
        await this.closeConn(this.session);
      } catch {}
      this.session = null;
    }
    this.database = null;
  }

  public async disconnect(): Promise<void> {
    await this.closeSession();
    if (this.admin !== null) {
      await this.beforeDisconnectAdmin();
      try {
        await this.closeConn(this.admin);
      } catch {}
      this.admin = null;
    }
    await this.afterDisconnect();
  }

  public async execute(
    sql: string,
    options?: SqlOptions,
  ): Promise<SqlResult[]> {
    if (this.admin === null) {
      throw new Error(`${this.engineLabel} is not connected.`);
    }
    return this.executeOnConn(this.session ?? this.admin, sql, options, true);
  }

  protected async executeOnConn(
    conn: TConn,
    sql: string,
    options?: SqlOptions,
    allowControl = false,
  ): Promise<SqlResult[]> {
    const started = performance.now();
    const split = splitScript(sql, this.dialect);
    if (split.error !== undefined) {
      return [emptyResult(0, started, split.error)];
    }

    const statements = split.statements.length > 0 ? split.statements : [sql];
    const timeoutMs = options?.timeoutMs ?? 0;
    const maxRows = options?.maxRows ?? DEFAULT_MAX_ROWS;
    let timer: NodeJS.Timeout | null = null;
    if (timeoutMs > 0 && allowControl && this.useCancelTimer) {
      timer = setTimeout(() => {
        void this.cancelActive();
      }, timeoutMs);
    }

    const results: SqlResult[] = [];

    try {
      for (const statement of statements) {
        const stmtStart = performance.now();
        if (allowControl) {
          const handled = await handleDbControlStatement(statement, {
            hasAdmin: this.admin !== null,
            hasSession: () => this.session !== null,
            currentDatabase: () => this.database,
            results,
            started: stmtStart,
            rejectUseError: this.rejectUseError,
            parseConnect: this.parseConnect,
            useDatabase: (name) => this.useDatabase(name),
            createDatabase: (dbName, created) => this.createControlDb(dbName, created),
            dropDatabase: (dbName, dropped) => this.dropControlDb(dbName, dropped),
            validateDrop: (dbName) => this.validateDropDb(dbName),
            closeSession: () => this.closeSession(),
            allowWithoutSession: (stmt) => this.allowWithoutSession(stmt),
          });
          if (handled) continue;
        }

        const activeConn = allowControl ? (this.session ?? this.admin!) : conn;
        try {
          const produced = await this.execStatement(
            activeConn,
            statement,
            maxRows,
            stmtStart,
            options,
          );
          for (const entry of produced) {
            results.push({ ...entry, statementIndex: results.length });
          }
        } catch (error) {
          results.push(
            emptyResult(results.length, stmtStart, errorMessage(error)),
          );
        }
      }

      if (allowControl && this.session !== null) {
        try {
          const detected = await this.detectActiveDatabase();
          if (detected !== null) {
            this.database = detected;
          }
        } catch {}
      }

      if (results.length === 0) {
        return [emptyResult(0, started, undefined, "Statement completed.")];
      }
      return results;
    } finally {
      if (timer !== null) clearTimeout(timer);
    }
  }

  public async isolatedRun(setupSql: string, sql: string): Promise<SqlResult[]> {
    return runIsolatedTempDb({
      connected: this.admin !== null,
      label: this.engineLabel,
      setupSql,
      sql,
      createDb: (tempDb) => this.createTempDb(tempDb),
      openConn: (tempDb) => this.openTempConn(tempDb),
      closeConn: (conn) => this.closeConn(conn),
      execOnConn: (conn, query, options) =>
        this.executeOnConn(conn, query, options),
      dropDb: (tempDb) => this.dropTempDb(tempDb),
    });
  }

  public async initializeDatabase(
    setupSql?: string,
    name?: string,
    reset = false,
  ): Promise<void> {
    if (this.admin === null) {
      await this.connect();
    }
    const dbName = resolveInitDbName(name, this.database);
    if (reset && dbName !== this.protectedInitDb) {
      if (
        this.database?.toLowerCase() === dbName.toLowerCase() &&
        this.session !== null
      ) {
        await this.closeSession();
      }
      await this.dropControlDb(dbName, { ifClause: true, tail: "" });
    }
    await this.ensureInitDb(dbName);
    await this.useDatabase(dbName);
    await seedDatabaseIfNeeded(this, setupSql, reset);
  }
}
