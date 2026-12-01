import type { DatabaseSync as SqliteDatabase } from "node:sqlite";
import { existsSync, mkdirSync, readdirSync, rmSync } from "node:fs";
import { dirname, join } from "node:path";
import { addonManager } from "../../addons/manager";
import {
  parseCreateDatabase,
  parseDropDatabase,
  parseUseStatement,
  splitScript,
  stripLeadingComments,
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
  NO_DATABASE_ERROR,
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
  for (const rule of FORBIDDEN) {
    if (rule.regex.test(sql)) return rule.message;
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

function normalizeDbKey(name: string): string {
  const trimmed = name.trim();
  if (
    trimmed.length === 0 ||
    trimmed.includes("/") ||
    trimmed.includes("\\") ||
    trimmed.includes("..")
  ) {
    throw new Error(`Invalid SQLite database name "${name}".`);
  }
  const cleaned = trimmed
    .toLowerCase()
    .replace(/[^a-z0-9_-]+/g, "_")
    .replace(/^_+|_+$/g, "");
  if (cleaned.length === 0) {
    throw new Error(`Invalid SQLite database name "${name}".`);
  }
  return cleaned;
}

interface SqliteRuntimeModule {
  DatabaseSync: typeof import("node:sqlite").DatabaseSync;
}

function loadSqliteModule(): SqliteRuntimeModule {
  return addonManager
    .resolveDriverModule<{ load: () => SqliteRuntimeModule }>(
      "com.logixzen.driver-sqlite",
    )
    .load();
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
    const key = normalizeDbKey(name);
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

  public has(name: string): boolean {
    const key = normalizeDbKey(name);
    return this.databases.has(key) || existsSync(this.fileFor(key));
  }

  public initialize(
    setupSql: string | undefined,
    name: string,
    reset: boolean,
  ): void {
    const key = normalizeDbKey(name);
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
    const key = normalizeDbKey(name);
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
    const key = normalizeDbKey(name);
    const filePath = this.fileFor(key);
    if (this.databases.has(key) || existsSync(filePath)) {
      if (!ifMissing) {
        throw new Error(`Database "${name}" already exists.`);
      }
      if (!this.databases.has(key)) {
        this.open(filePath, key);
      } else {
        this.currentName = key;
      }
      return `Database "${name}" already exists.`;
    }
    this.open(filePath, key);
    return `Database "${name}" created.`;
  }

  private drop(name: string, ifMissing: boolean): string {
    const key = normalizeDbKey(name);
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
        "SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%' ORDER BY name",
      )
      .all() as Array<{ name: string }>;

    return tables.map(({ name }) => {
      const quoted = `"${name.replace(/"/g, '""')}"`;
      const ddlRow = database
        .prepare(
          "SELECT sql FROM sqlite_master WHERE type = 'table' AND name = ?",
        )
        .get(name) as { sql?: unknown } | undefined;
      const ddl = typeof ddlRow?.sql === "string" ? ddlRow.sql : "";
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

      const sampleRows = database
        .prepare(`SELECT * FROM ${quoted} LIMIT 5`)
        .all()
        .map((row) => formatSqlRow(row as Record<string, unknown>));

      const foreignKeys = database
        .prepare(`PRAGMA foreign_key_list(${quoted})`)
        .all()
        .map((key) => ({
          from: String(key.from),
          table: String(key.table),
          to: String(key.to),
        }));

      const primaryKey = columns
        .filter((column) => column.primaryKey)
        .map((column) => column.name);

      return {
        name,
        columns,
        sampleRows,
        primaryKey: primaryKey.length > 0 ? primaryKey : undefined,
        foreignKeys,
      };
    });
  }
}

const sqliteEngine = new SqliteEngine();

export function isolatedSqliteRun(setupSql: string, sql: string): SqlResult[] {
  const engine = new SqliteEngine();
  engine.openMemory("isolated");
  try {
    if (setupSql.trim().length > 0) {
      engine.execute(setupSql, Number.MAX_SAFE_INTEGER);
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
    const { DatabaseSync } = loadSqliteModule();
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
    const target = name?.trim() || sqliteEngine.current();
    if (!target) {
      throw new Error(NO_DATABASE_ERROR);
    }
    sqliteEngine.initialize(setupSql, target, reset);
  }

  public async cancel(): Promise<void> {
    return Promise.resolve();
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

  public async healthCheck(): Promise<boolean> {
    try {
      const results = await this.execute("SELECT 1 AS ok;", { maxRows: 1 });
      return results[0]?.rows[0]?.ok === 1;
    } catch {
      return false;
    }
  }
}
