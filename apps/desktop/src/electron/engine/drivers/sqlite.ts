import type { DatabaseSync as SqliteDatabase } from "node:sqlite";
import { existsSync, mkdirSync, readdirSync, rmSync } from "node:fs";
import { dirname, join } from "node:path";
import {
  parseCreateDatabase,
  parseDropDatabase,
  parseUseStatement,
  splitScript,
  stripLeadingComments,
  stripSqlStringsAndComments,
} from "../../../shared/sql";
import type {
  SqlResult,
  TableInfo,
} from "../../../shared/desktop-api";
import type { EngineDialect } from "../../../shared/engines";
import { sqliteDatabasesDir } from "../../paths";
import { formatSqlRow } from "../value-formatter";
import {
  DEFAULT_MAX_ROWS,
  emptyResult,
  loadDriverModule,
  loadDriverModuleAsync,
  makeTableInfo,
  NO_DATABASE_ERROR,
  normalizeDbName,
  resolveInitDbName,
  type EngineDriver,
  type SqlOptions,
} from "./base";

const FORBIDDEN = [
  { regex: /\bATTACH\s+/i, message: "ATTACH DATABASE is not allowed." },
  { regex: /\bDETACH\s+/i, message: "DETACH DATABASE is not allowed." },
  { regex: /\bLOAD_EXTENSION\b/i, message: "LOAD_EXTENSION is not allowed." },
  {
    regex: /\bCREATE\s+VIRTUAL\s+TABLE/i,
    message: "Virtual tables are not allowed.",
  },
];

function safetyError(sql: string): string | null {
  const cleaned = stripSqlStringsAndComments(sql, "sqlite");
  for (const rule of FORBIDDEN) {
    if (rule.regex.test(cleaned)) return rule.message;
  }
  return null;
}

function returnsRows(sql: string): boolean {
  const trimmed = stripLeadingComments(sql).trim().toUpperCase();
  return (
    trimmed.startsWith("SELECT") ||
    trimmed.startsWith("WITH") ||
    trimmed.startsWith("VALUES") ||
    trimmed.startsWith("PRAGMA") ||
    trimmed.startsWith("EXPLAIN") ||
    /^(?:INSERT|UPDATE|DELETE)\b[\s\S]*\bRETURNING\b/.test(trimmed)
  );
}

interface SqliteRuntimeModule {
  DatabaseSync: typeof import("node:sqlite").DatabaseSync;
}

function loadSqliteModule(): SqliteRuntimeModule {
  return loadDriverModule<SqliteRuntimeModule>("com.logixzen.driver-sqlite");
}

function loadSqliteModuleAsync(): Promise<SqliteRuntimeModule> {
  return loadDriverModuleAsync<SqliteRuntimeModule>("com.logixzen.driver-sqlite");
}

function runPreparedOrExec(
  database: SqliteDatabase,
  statement: string,
  index: number,
  started: number,
  maxRows: number,
): SqlResult {
  if (returnsRows(statement)) {
    const prepared = database.prepare(statement);
    const columns = prepared.columns().map((column) => column.name);
    const rows: Record<string, unknown>[] = [];
    for (const row of prepared.iterate()) {
      rows.push(formatSqlRow(row as Record<string, unknown>));
      if (rows.length >= maxRows) break;
    }
    return {
      columns,
      rows,
      rowsAffected: 0,
      statementIndex: index,
      isSelect: true,
      executionTimeMs: Math.round(performance.now() - started),
    };
  }

  database.exec(statement);
  const changes = database
    .prepare("SELECT changes() AS changes")
    .get() as { changes?: number };
  return {
    columns: [],
    rows: [],
    rowsAffected:
      typeof changes?.changes === "number" ? changes.changes : 0,
    statementIndex: index,
    isSelect: false,
    executionTimeMs: Math.round(performance.now() - started),
  };
}

class SqliteEngine {
  private databases = new Map<string, SqliteDatabase>();
  private currentName: string | null = null;
  private baseDir = sqliteDatabasesDir();

  public setBaseDir(dir: string): void {
    this.baseDir = dir;
  }

  private get active(): SqliteDatabase | null {
    if (this.currentName === null) return null;
    return this.databases.get(this.currentName) ?? null;
  }

  private fileFor(key: string): string {
    return join(this.baseDir, `${key}.db`);
  }

  public openMemory(name: string): void {
    this.close(name);
    const { DatabaseSync } = loadSqliteModule();
    const database = new DatabaseSync(":memory:");
    database.exec("PRAGMA foreign_keys = ON;");
    this.databases.set(name, database);
    this.currentName = name;
  }

  public open(filePath: string, name: string): void {
    const key = normalizeDbName(name);
    mkdirSync(dirname(filePath), { recursive: true, mode: 0o700 });
    this.close(key);
    const { DatabaseSync } = loadSqliteModule();
    const database = new DatabaseSync(filePath);
    database.exec("PRAGMA journal_mode = WAL;");
    database.exec("PRAGMA foreign_keys = ON;");
    database.exec("PRAGMA busy_timeout = 5000;");
    database.exec("PRAGMA synchronous = NORMAL;");
    this.databases.set(key, database);
    this.currentName = key;
  }

  public close(name: string): void {
    const key = name.toLowerCase();
    const database = this.databases.get(key);
    if (database === undefined) return;
    try {
      database.close();
    } catch {}
    this.databases.delete(key);
    if (this.currentName === key) {
      this.currentName = null;
    }
  }

  public closeAll(): void {
    for (const database of this.databases.values()) {
      try {
        database.close();
      } catch {}
    }
    this.databases.clear();
    this.currentName = null;
  }

  public initialize(
    setupSql: string | undefined,
    name: string,
    reset: boolean,
  ): void {
    const key = normalizeDbName(name);
    const filePath = this.fileFor(key);
    if (reset) {
      this.close(key);
      for (const suffix of ["", "-wal", "-shm"]) {
        try {
          rmSync(`${filePath}${suffix}`, { force: true });
        } catch {}
      }
    }
    if (!this.databases.has(key)) {
      this.open(filePath, key);
    } else {
      this.currentName = key;
    }
    const db = this.databases.get(key);
    if (
      db !== undefined &&
      setupSql !== undefined &&
      setupSql.trim().length > 0 &&
      (reset || this.getSchema().length === 0)
    ) {
      const results = this.execute(setupSql, Number.MAX_SAFE_INTEGER);
      const failed = results.find((item) => item.error !== undefined);
      if (failed?.error) {
        throw new Error(failed.error);
      }
      this.currentName = key;
    }
  }

  public list(): string[] {
    const names = new Set<string>(this.databases.keys());
    if (existsSync(this.baseDir)) {
      for (const entry of readdirSync(this.baseDir)) {
        if (entry.endsWith(".db")) {
          names.add(entry.slice(0, -3).toLowerCase());
        }
      }
    }
    return [...names].sort();
  }

  public use(name: string): void {
    const key = normalizeDbName(name);
    if (this.databases.has(key)) {
      this.currentName = key;
      return;
    }
    const filePath = this.fileFor(key);
    if (existsSync(filePath)) {
      this.open(filePath, key);
      return;
    }
    throw new Error(`Database "${name}" does not exist.`);
  }

  public current(): string | null {
    return this.currentName;
  }

  private create(name: string, ifMissing: boolean): string {
    const key = normalizeDbName(name);
    const filePath = this.fileFor(key);
    if (this.databases.has(key) || existsSync(filePath)) {
      if (!ifMissing) {
        throw new Error(`Database "${name}" already exists.`);
      }
      if (this.currentName === null) {
        if (!this.databases.has(key)) {
          this.open(filePath, key);
        } else {
          this.currentName = key;
        }
      }
      return `Database "${name}" already exists.`;
    }
    const previousName = this.currentName;
    this.open(filePath, key);
    if (previousName !== null) {
      this.currentName = previousName;
    }
    return `Database "${name}" created.`;
  }

  private drop(name: string, ifMissing: boolean): string {
    const key = normalizeDbName(name);
    const filePath = this.fileFor(key);
    const existsOnDisk = existsSync(filePath);
    const isOpen = this.databases.has(key);
    if (!existsOnDisk && !isOpen) {
      if (!ifMissing) {
        throw new Error(`Database "${name}" does not exist.`);
      }
      return `Database "${name}" not present.`;
    }
    this.close(key);
    for (const suffix of ["", "-wal", "-shm"]) {
      try {
        rmSync(`${filePath}${suffix}`, { force: true });
      } catch {}
    }
    return `Database "${name}" removed.`;
  }

  public execute(sql: string, maxRows = DEFAULT_MAX_ROWS): SqlResult[] {
    const split = splitScript(sql, "sqlite");
    if (split.error !== undefined) {
      return [emptyResult(0, performance.now(), split.error)];
    }
    const results: SqlResult[] = [];
    let statementIndex = 0;

    const run = (statement: string): void => {
      const started = performance.now();
      const index = statementIndex;
      statementIndex += 1;

      const stripped = stripLeadingComments(statement);
      const firstLineEnd = stripped.indexOf("\n");
      const firstLine = (
        firstLineEnd === -1 ? stripped : stripped.slice(0, firstLineEnd)
      )
        .trim()
        .replace(/;+\s*$/, "");

      const useTarget = parseUseStatement(firstLine);
      if (useTarget !== null) {
        try {
          this.use(useTarget);
          results.push(
            emptyResult(
              index,
              started,
              undefined,
              `Switched database to "${useTarget}".`,
            ),
          );
        } catch (error) {
          results.push(
            emptyResult(index, started, (error as Error).message),
          );
        }
        const remainder =
          firstLineEnd === -1 ? "" : stripped.slice(firstLineEnd + 1).trim();
        if (remainder.length > 0) run(remainder);
        return;
      }

      const created = parseCreateDatabase(statement);
      if (created !== null) {
        try {
          if (created.tail.length > 0) {
            throw new Error(
              `SQLite CREATE DATABASE does not accept trailing options (${created.tail}).`,
            );
          }
          results.push(
            emptyResult(
              index,
              started,
              undefined,
              this.create(created.name, created.ifClause),
            ),
          );
        } catch (error) {
          results.push(
            emptyResult(index, started, (error as Error).message),
          );
        }
        return;
      }

      const dropped = parseDropDatabase(statement);
      if (dropped !== null) {
        try {
          results.push(
            emptyResult(
              index,
              started,
              undefined,
              this.drop(dropped.name, dropped.ifClause),
            ),
          );
        } catch (error) {
          results.push(
            emptyResult(index, started, (error as Error).message),
          );
        }
        return;
      }

      const blocked = safetyError(statement);
      if (blocked !== null) {
        results.push(emptyResult(index, started, blocked));
        return;
      }

      const database = this.active;
      if (database === null) {
        if (!returnsRows(statement)) {
          results.push(emptyResult(index, started, NO_DATABASE_ERROR));
          return;
        }
        const { DatabaseSync } = loadSqliteModule();
        const transient = new DatabaseSync(":memory:");
        try {
          results.push(
            runPreparedOrExec(transient, statement, index, started, maxRows),
          );
        } catch (error) {
          const message = (error as Error).message;
          results.push(
            emptyResult(
              index,
              started,
              /no such table/i.test(message) ? NO_DATABASE_ERROR : message,
            ),
          );
        } finally {
          try {
            transient.close();
          } catch {}
        }
        return;
      }

      try {
        results.push(
          runPreparedOrExec(database, statement, index, started, maxRows),
        );
      } catch (error) {
        results.push(
          emptyResult(index, started, (error as Error).message),
        );
      }
    };

    for (const statement of split.statements) {
      run(statement);
    }

    return results;
  }

  public getSchema(): TableInfo[] {
    const database = this.active;
    if (database === null) return [];

    const tables = database
      .prepare(
        "SELECT name, sql FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%' ORDER BY name",
      )
      .all() as Array<{ name: string; sql?: unknown }>;

    return tables.map(({ name, sql }) => {
      const quoted = `"${name.replace(/"/g, '""')}"`;
      const ddl = typeof sql === "string" ? sql : "";
      const rawColumns = database
        .prepare(`PRAGMA table_info(${quoted})`)
        .all();
      const pkCount = rawColumns.filter((column) => Number(column.pk) !== 0).length;
      const hasAutoKeyword = /\bAUTOINCREMENT\b/i.test(ddl);
      const columns = rawColumns.map((column) => {
        const type = String(column.type);
        const primaryKey = Number(column.pk) !== 0;
        const autoIncrement =
          (pkCount === 1 && primaryKey && /^integer$/i.test(type.trim())) ||
          (primaryKey && hasAutoKeyword);
        return {
          cid: Number(column.cid),
          name: String(column.name),
          type,
          notNull: Number(column.notnull) === 1,
          defaultValue: column.dflt_value,
          primaryKey,
          autoIncrement,
        };
      });

      const foreignKeys = database
        .prepare(`PRAGMA foreign_key_list(${quoted})`)
        .all()
        .map((key) => ({
          from: String(key.from),
          table: String(key.table),
          to: String(key.to),
        }));

      return makeTableInfo(name, columns, foreignKeys);
    });
  }
}

const sqliteEngine = new SqliteEngine();

export async function isolatedSqliteRun(
  setupSql: string,
  sql: string,
): Promise<SqlResult[]> {
  await loadSqliteModuleAsync();
  const engine = new SqliteEngine();
  engine.openMemory("isolated");
  try {
    if (setupSql.trim().length > 0) {
      const setupResults = engine.execute(setupSql, Number.MAX_SAFE_INTEGER);
      const failed = setupResults.find((item) => item.error !== undefined);
      if (failed?.error) {
        return [emptyResult(0, performance.now(), failed.error)];
      }
    }
    return engine.execute(sql, Number.MAX_SAFE_INTEGER);
  } finally {
    engine.close("isolated");
  }
}

export class SqliteDriver implements EngineDriver {
  readonly dialect: EngineDialect = "sqlite";

  constructor(private readonly baseDir = sqliteDatabasesDir()) {}

  public async connect(): Promise<void> {
    const { DatabaseSync } = await loadSqliteModuleAsync();
    const probe = new DatabaseSync(":memory:");
    probe.close();
    mkdirSync(this.baseDir, { recursive: true, mode: 0o700 });
    sqliteEngine.setBaseDir(this.baseDir);
  }

  public async disconnect(): Promise<void> {
    sqliteEngine.closeAll();
  }

  public async execute(
    sql: string,
    options?: SqlOptions,
  ): Promise<SqlResult[]> {
    return sqliteEngine.execute(sql, options?.maxRows ?? DEFAULT_MAX_ROWS);
  }

  public async initializeDatabase(
    setupSql?: string,
    name?: string,
    reset = false,
  ): Promise<void> {
    sqliteEngine.initialize(setupSql, resolveInitDbName(name, sqliteEngine.current()), reset);
  }

  public async getSchema(): Promise<TableInfo[]> {
    return sqliteEngine.getSchema();
  }

  public async listDatabases(): Promise<string[]> {
    return sqliteEngine.list();
  }

  public async useDatabase(name: string): Promise<void> {
    sqliteEngine.use(name);
  }

  public currentDatabase(): string | null {
    return sqliteEngine.current();
  }
}
