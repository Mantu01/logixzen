import { execFile } from "node:child_process";
import { existsSync } from "node:fs";
import { join } from "node:path";
import type { EngineDialect } from "../../../shared/engines";
import type {
  SqlResult,
  TableInfo,
} from "../../../shared/desktop-api";
import { formatSqlRow } from "../value-formatter";
import {
  addGroupedSet,
  buildTableInfos,
  emptyResult,
  isScalarReadOnly,
  loadDriverModule,
  loadDriverModuleAsync,
  normalizeDbName,
  pushGrouped,
  ServerDriverBase,
  type SqlOptions,
} from "./base";

interface SqlQueryResult {
  results: unknown[][];
  meta: Array<Array<{ name: string }>>;
  counts: Array<number | undefined>;
  info?: string[];
}

interface SqlConnection {
  promises: {
    query: (
      sql: string,
      params?: unknown[],
      options?: { timeoutMs?: number },
    ) => Promise<SqlQueryResult>;
    close: () => Promise<void>;
  };
}

interface MsnodesqlModule {
  promises: {
    open: (connectionString: string) => Promise<SqlConnection>;
  };
}

function loadSqlServerModule(): MsnodesqlModule {
  return loadDriverModule<{ msnodesqlv8: MsnodesqlModule }>(
    "com.logixzen.driver-sqlserver",
  ).msnodesqlv8;
}

async function loadSqlServerModuleAsync(): Promise<MsnodesqlModule> {
  const mod = await loadDriverModuleAsync<{ msnodesqlv8: MsnodesqlModule }>(
    "com.logixzen.driver-sqlserver",
  );
  return mod.msnodesqlv8;
}

const INSTANCE = "LogixZenPractice";
const SYSTEM_DATABASES = new Set(["master", "tempdb", "model", "msdb"]);
const ODBC_DRIVERS = [
  "ODBC Driver 18 for SQL Server",
  "ODBC Driver 17 for SQL Server",
  "ODBC Driver 13 for SQL Server",
  "SQL Server Native Client 11.0",
];

interface CommandResult {
  stdout: string;
  stderr: string;
  exitCode: number;
}

function run(
  executable: string,
  args: string[],
  timeoutMs = 30000,
): Promise<CommandResult> {
  return new Promise((resolve) => {
    execFile(
      executable,
      args,
      { windowsHide: true, timeout: timeoutMs },
      (error, stdout, stderr) => {
        resolve({
          stdout: stdout ?? "",
          stderr: stderr ?? "",
          exitCode: error === null ? 0 : 1,
        });
      },
    );
  });
}

export function findLocalDbExecutable(): string | null {
  if (process.platform !== "win32") return null;
  const programFiles = process.env.ProgramFiles ?? "C:\\Program Files";
  const candidates = ["170", "160", "150", "140", "130", "120"];
  for (const version of candidates) {
    const candidate = join(
      programFiles,
      "Microsoft SQL Server",
      version,
      "Tools",
      "Binn",
      "SqlLocalDB.exe",
    );
    if (existsSync(candidate)) return candidate;
  }
  return null;
}

function localDbBinary(): string {
  return findLocalDbExecutable() ?? "sqllocaldb.exe";
}

export class SqlServerDriver extends ServerDriverBase<SqlConnection> {
  readonly dialect: EngineDialect = "tsql";
  protected readonly engineLabel = "SQL Server";
  private driverName: string | null = null;
  private pipe: string | null = null;

  private async ensureInstance(): Promise<void> {
    if (process.platform !== "win32") {
      throw new Error("SQL Server LocalDB requires Windows.");
    }
    const binary = localDbBinary();
    const info = await run(binary, ["info", INSTANCE]);
    const exists = /Name:\s*\S+/i.test(info.stdout);
    if (!exists) {
      const created = await run(binary, ["create", INSTANCE]);
      if (
        created.exitCode !== 0 &&
        !/already exists/i.test(created.stdout + created.stderr)
      ) {
        throw new Error(
          `Could not create the LocalDB instance: ${(created.stderr || created.stdout).trim()}`,
        );
      }
    }
    const startResult = await run(binary, ["start", INSTANCE], 60000);
    const started = await run(binary, ["info", INSTANCE]);
    const pipeMatch = /Instance pipe name:\s*(np:[^\r\n]+)/i.exec(
      started.stdout,
    );
    const pipeLine = pipeMatch?.[1]?.trim();
    if (!pipeLine) {
      throw new Error(
        `SQL Server LocalDB pipe name is unavailable (${(startResult.stderr || startResult.stdout || started.stderr || started.stdout).trim()}).`,
      );
    }
    this.pipe = pipeLine;
  }

  private buildConnection(database: string): string {
    if (this.pipe === null) {
      throw new Error("SQL Server LocalDB is not started.");
    }
    const driver = this.driverName ?? ODBC_DRIVERS[0]!;
    return [
      `Driver={${driver}}`,
      `Server=${this.pipe}`,
      `Database=${database}`,
      "Trusted_Connection=Yes",
      "Encrypt=No",
      "TrustServerCertificate=Yes",
      "Connect Timeout=10",
    ].join(";");
  }

  public async connect(): Promise<void> {
    await this.ensureInstance();

    let lastError: unknown = new Error("No ODBC driver is available.");
    const sql = await loadSqlServerModuleAsync();
    for (const driver of ODBC_DRIVERS) {
      this.driverName = driver;
      try {
        this.admin = await sql.promises.open(this.buildConnection("master"));
        break;
      } catch (error) {
        lastError = error;
        this.admin = null;
      }
    }

    if (this.admin === null) {
      throw new Error(
        `SQL Server requires the Microsoft ODBC Driver. Install it and retry: ${
          lastError instanceof Error ? lastError.message : String(lastError)
        }`,
      );
    }

    this.session = null;
    this.database = null;
  }

  protected closeConn(conn: SqlConnection): Promise<void> {
    return conn.promises.close();
  }

  protected override async afterDisconnect(): Promise<void> {
    await run(localDbBinary(), ["stop", INSTANCE, "-k"]);
  }

  protected override allowWithoutSession(statement: string): boolean {
    return (
      isScalarReadOnly(statement) ||
      /\b(?:CREATE|DROP|ALTER)\s+DATABASE\b/i.test(statement)
    );
  }

  protected async createControlDb(
    dbName: string,
    created: { ifClause: boolean; tail: string },
  ): Promise<void> {
    if (created.ifClause) {
      throw new Error(
        `Incorrect syntax near 'IF'. SQL Server uses: IF DB_ID(N'${dbName}') IS NULL CREATE DATABASE [${dbName}].`,
      );
    }
    const suffix = created.tail.length > 0 ? ` ${created.tail}` : "";
    await this.admin!.promises.query(`CREATE DATABASE [${dbName}]${suffix};`);
  }

  protected async dropControlDb(
    dbName: string,
    dropped: { ifClause: boolean },
  ): Promise<void> {
    await this.admin!.promises.query(
      dropped.ifClause
        ? `IF DB_ID(N'${dbName}') IS NOT NULL BEGIN ALTER DATABASE [${dbName}] SET SINGLE_USER WITH ROLLBACK IMMEDIATE; DROP DATABASE [${dbName}]; END`
        : `ALTER DATABASE [${dbName}] SET SINGLE_USER WITH ROLLBACK IMMEDIATE; DROP DATABASE [${dbName}];`,
    );
  }

  protected override readonly protectedInitDb = "master";

  protected override validateDropDb(dbName: string): string | null {
    return SYSTEM_DATABASES.has(dbName.toLowerCase())
      ? `Cannot drop system database "${dbName}".`
      : null;
  }

  protected async execStatement(
    conn: SqlConnection,
    batch: string,
    maxRows: number,
    batchStart: number,
    options?: SqlOptions,
  ): Promise<SqlResult[]> {
    const result = await conn.promises.query(
      batch,
      [],
      options?.timeoutMs ? { timeoutMs: options.timeoutMs } : undefined,
    );
    const elapsed = Math.round(performance.now() - batchStart);
    const info = result.info ?? [];

    if (result.results.length === 0) {
      return [
        emptyResult(
          0,
          batchStart,
          undefined,
          info.join("\n") || "Statement completed.",
        ),
      ];
    }

    const out: SqlResult[] = [];
    for (let index = 0; index < result.results.length; index += 1) {
      const rawRows = result.results[index] ?? [];
      const meta = result.meta[index] ?? [];
      const columns = meta.map((column: { name: string }) => column.name);
      const rows = rawRows
        .slice(0, maxRows)
        .map((row: unknown) => formatSqlRow(row as Record<string, unknown>));
      const count = result.counts[index];
      out.push({
        columns,
        rows,
        rowsAffected: typeof count === "number" && count >= 0 ? count : 0,
        executionTimeMs: elapsed,
        isSelect: columns.length > 0,
        statementIndex: 0,
        message:
          columns.length === 0 && info[index] !== undefined
            ? info[index]
            : undefined,
      });
    }
    return out;
  }

  protected override async detectActiveDatabase(): Promise<string | null> {
    if (this.session === null) return null;
    const dbRes = await this.session.promises.query("SELECT DB_NAME() AS db");
    const activeDb = (dbRes.results[0]?.[0] as { db?: string } | undefined)?.db;
    if (
      typeof activeDb === "string" &&
      activeDb.length > 0 &&
      !SYSTEM_DATABASES.has(activeDb.toLowerCase())
    ) {
      return activeDb;
    }
    return null;
  }

  protected async createTempDb(tempDb: string): Promise<void> {
    await this.admin!.promises.query(`CREATE DATABASE [${tempDb}]`);
  }

  protected openTempConn(tempDb: string): Promise<SqlConnection> {
    return loadSqlServerModule().promises.open(this.buildConnection(tempDb));
  }

  protected async dropTempDb(tempDb: string): Promise<void> {
    await this.dropControlDb(tempDb, { ifClause: true });
  }

  protected async ensureInitDb(dbName: string): Promise<void> {
    await this.admin!.promises.query(
      `IF DB_ID(N'${dbName}') IS NULL CREATE DATABASE [${dbName}]`,
    );
  }

  public async getSchema(): Promise<TableInfo[]> {
    if (this.session === null || this.database === null) return [];

    const tables = await this.session.promises.query(
      `SELECT TABLE_NAME AS name FROM INFORMATION_SCHEMA.TABLES
       WHERE TABLE_SCHEMA = SCHEMA_NAME() AND TABLE_TYPE = 'BASE TABLE'
       ORDER BY TABLE_NAME`,
    );
    const tableRows = tables.results[0] ?? [];
    if (tableRows.length === 0) return [];

    const columnsResult = await this.session.promises.query(
      `SELECT TABLE_NAME AS table_name, ORDINAL_POSITION AS cid, COLUMN_NAME AS name,
              DATA_TYPE AS type, IS_NULLABLE AS nullable, COLUMN_DEFAULT AS default_value,
              COLUMNPROPERTY(OBJECT_ID(QUOTENAME(TABLE_SCHEMA) + '.' + QUOTENAME(TABLE_NAME)), COLUMN_NAME, 'IsIdentity') AS is_identity
       FROM INFORMATION_SCHEMA.COLUMNS
       WHERE TABLE_SCHEMA = SCHEMA_NAME()
       ORDER BY TABLE_NAME, ORDINAL_POSITION`,
    );

    const primaryResult = await this.session.promises.query(
      `SELECT tc.TABLE_NAME AS table_name, kcu.COLUMN_NAME AS name
       FROM INFORMATION_SCHEMA.TABLE_CONSTRAINTS tc
       JOIN INFORMATION_SCHEMA.KEY_COLUMN_USAGE kcu
         ON tc.CONSTRAINT_NAME = kcu.CONSTRAINT_NAME
        AND tc.TABLE_SCHEMA = kcu.TABLE_SCHEMA
       WHERE tc.CONSTRAINT_TYPE = 'PRIMARY KEY'
         AND tc.TABLE_SCHEMA = SCHEMA_NAME()`,
    );

    const pkByTable = new Map<string, Set<string>>();
    for (const entry of primaryResult.results[0] ?? []) {
      const row = entry as { table_name: string; name: string };
      addGroupedSet(pkByTable, String(row.table_name), String(row.name));
    }

    const colsByTable = new Map<string, TableInfo["columns"]>();
    for (const entry of columnsResult.results[0] ?? []) {
      const col = entry as {
        table_name: string;
        cid: number;
        name: string;
        type: string;
        nullable: string;
        default_value: unknown;
        is_identity?: unknown;
      };
      const tbl = String(col.table_name);
      const colName = String(col.name);
      pushGrouped(colsByTable, tbl, {
        cid: Number(col.cid),
        name: colName,
        type: String(col.type),
        notNull: col.nullable === "NO",
        defaultValue: col.default_value,
        primaryKey: pkByTable.get(tbl)?.has(colName) ?? false,
        autoIncrement: Number(col.is_identity) === 1,
      });
    }

    const fkByTable = new Map<string, TableInfo["foreignKeys"]>();
    try {
      const fkResult = await this.session.promises.query(
        `SELECT OBJECT_NAME(fkc.parent_object_id) AS table_name,
                COL_NAME(fkc.parent_object_id, fkc.parent_column_id) AS from_column,
                OBJECT_NAME(fkc.referenced_object_id) AS target_table,
                COL_NAME(fkc.referenced_object_id, fkc.referenced_column_id) AS target_column
         FROM sys.foreign_key_columns fkc
         WHERE OBJECTPROPERTY(fkc.parent_object_id, 'IsMSShipped') = 0
           AND OBJECT_SCHEMA_NAME(fkc.parent_object_id) = SCHEMA_NAME()`,
      );
      for (const entry of fkResult.results[0] ?? []) {
        const fk = entry as {
          table_name: string;
          from_column: string;
          target_table: string;
          target_column: string;
        };
        pushGrouped(fkByTable, String(fk.table_name), {
          from: String(fk.from_column),
          table: String(fk.target_table),
          to: String(fk.target_column),
        });
      }
    } catch {}

    return buildTableInfos(
      tableRows.map((row) => String((row as { name: string }).name)),
      colsByTable,
      fkByTable,
    );
  }

  public async listDatabases(): Promise<string[]> {
    const conn = this.session ?? this.admin;
    if (conn === null) return [];
    try {
      const result = await conn.promises.query(
        "SELECT name FROM sys.databases WHERE database_id > 4 ORDER BY name",
      );
      return (result.results[0] ?? []).map((row: unknown) =>
        String((row as { name: string }).name),
      );
    } catch {
      return [];
    }
  }

  public async useDatabase(name: string): Promise<void> {
    const dbName = normalizeDbName(name);
    if (this.session === null) {
      this.session = await loadSqlServerModule().promises.open(
        this.buildConnection(dbName),
      );
    } else {
      await this.session.promises.query(
        `USE [${dbName.replace(/\]/g, "]]")}]`,
      );
    }
    this.database = dbName;
  }

  public static async deletePracticeInstance(): Promise<void> {
    const exe = findLocalDbExecutable();
    if (!exe) return;
    await run(exe, ["stop", INSTANCE, "-k"]);
    await run(exe, ["delete", INSTANCE]);
  }
}
