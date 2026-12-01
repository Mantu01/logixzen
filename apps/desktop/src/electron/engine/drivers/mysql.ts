import { execFile } from "node:child_process";
import { addonManager } from "../../addons/manager";
import { existsSync, mkdirSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import type { EngineDialect } from "../../../shared/engines";
import type {
  SqlResult,
  TableInfo,
} from "../../../shared/desktop-api";
import { errorMessage } from "../../../shared/format";
import {
  ensureEngineInstanceDirs,
  getInstanceConfigDir,
  getInstanceDataDir,
  getPacksDir,
} from "../paths";
import { getPackage, memoryProfile } from "../catalog";
import { findFreePort, supervisor } from "../supervisor";
import { storeSecret } from "../../secrets";
import {
  parseCreateDatabase,
  parseDropDatabase,
  parseUseStatement,
  splitScript,
} from "../../../shared/sql";
import { formatSqlRow } from "../value-formatter";
import {
  findExecutable,
  generateSecret,
  packRoot,
  waitFor,
} from "../util";
import {
  DEFAULT_MAX_ROWS,
  emptyResult,
  isScalarReadOnly,
  NO_DATABASE_ERROR,
  normalizeDbName,
  readRuntimePort,
  readSecretOrEmpty,
  runIsolatedTempDb,
  seedDatabaseIfNeeded,
  writeRuntimePort,
  type EngineDriver,
  type SqlOptions,
} from "./base";

const ENGINE_ID = "mysql" as const;
const DEFAULT_PORT = 3306;
const ADMIN_SECRET = "engine:mysql:root";
const SYSTEM_SCHEMAS = new Set([
  "information_schema",
  "performance_schema",
  "mysql",
  "sys",
]);

type RowDataPacket = Record<string, unknown>;

interface FieldPacket {
  name: string;
}

interface ConnectionOptions {
  host: string;
  port: number;
  user: string;
  password: string;
  database?: string;
  connectTimeout: number;
  multipleStatements: boolean;
}

interface Connection {
  threadId?: number;
  query: <T = unknown>(
    sql: string,
    params?: unknown[],
  ) => Promise<[T, FieldPacket[]]>;
  end: () => Promise<void>;
}

interface MysqlModule {
  createConnection: (options: ConnectionOptions) => Promise<Connection>;
}

function loadMysqlModule(): MysqlModule {
  return addonManager
    .resolveDriverModule<{ load: () => MysqlModule }>(
      "com.logixzen.driver-mysql",
    )
    .load();
}

export class MysqlDriver implements EngineDriver {
  readonly dialect: EngineDialect = "mysql";
  private admin: Connection | null = null;
  private session: Connection | null = null;
  private database: string | null = null;
  private serverPort = DEFAULT_PORT;
  private rootPassword = "";

  public get port(): number {
    return this.serverPort;
  }

  private paths(): {
    dataDir: string;
    configDir: string;
    packDir: string;
    configFile: string;
  } {
    const version = getPackage(ENGINE_ID)?.version ?? "1";
    ensureEngineInstanceDirs(ENGINE_ID);
    const configDir = getInstanceConfigDir(ENGINE_ID);
    return {
      dataDir: getInstanceDataDir(ENGINE_ID),
      configDir,
      packDir: packRoot(getPacksDir(ENGINE_ID, version)),
      configFile: join(
        configDir,
        process.platform === "win32" ? "my.ini" : "my.cnf",
      ),
    };
  }

  private resolveBinary(name: string): string {
    const found = findExecutable(this.paths().packDir, name);
    if (found === null) {
      throw new Error(
        `MySQL package is incomplete: ${name} was not found. Repair the engine from Databases.`,
      );
    }
    return found;
  }

  private runBinary(
    name: string,
    args: string[],
    timeoutMs = 300000,
  ): Promise<{ stdout: string; stderr: string }> {
    return new Promise((resolve, reject) => {
      execFile(
        this.resolveBinary(name),
        args,
        {
          windowsHide: true,
          timeout: timeoutMs,
          cwd: this.paths().packDir,
          env: process.env,
        },
        (error, stdout, stderr) => {
          if (error) {
            reject(
              new Error(
                `MySQL ${name} failed: ${(stderr || stdout || error.message).trim()}`,
              ),
            );
            return;
          }
          resolve({ stdout, stderr });
        },
      );
    });
  }

  private async initialize(): Promise<void> {
    const { dataDir, configDir, packDir, configFile } = this.paths();
    const initialized = existsSync(join(dataDir, "mysql"));

    if (initialized) {
      this.serverPort = readRuntimePort(configDir) ?? DEFAULT_PORT;
      this.rootPassword = await readSecretOrEmpty(ADMIN_SECRET);
      if (this.rootPassword.length === 0) {
        throw new Error(
          "MySQL credentials for this instance are missing. Use Repair in Databases to re-initialize it.",
        );
      }
      return;
    }

    rmSync(dataDir, { recursive: true, force: true });
    mkdirSync(dataDir, { recursive: true, mode: 0o700 });
    this.rootPassword = generateSecret();
    await storeSecret(ADMIN_SECRET, this.rootPassword);

    await this.runBinary("mysqld", [
      "--initialize-insecure",
      `--datadir=${dataDir}`,
      `--basedir=${packDir}`,
    ]);

    this.serverPort = await findFreePort(DEFAULT_PORT);
    writeRuntimePort(configDir, this.serverPort);

    const profile = memoryProfile();
    const memory =
      profile === "low"
        ? [
            "innodb_buffer_pool_size=64M",
            "max_connections=20",
            "tmp_table_size=16M",
          ]
        : [
            "innodb_buffer_pool_size=256M",
            "max_connections=50",
            "tmp_table_size=32M",
          ];

    const settings = [
      "[mysqld]",
      `basedir=${packDir.replace(/\\/g, "/")}`,
      `datadir=${dataDir.replace(/\\/g, "/")}`,
      "bind-address=127.0.0.1",
      `port=${this.serverPort}`,
      "mysqlx=0",
      "performance_schema=OFF",
      "skip-log-bin",
      "secure_file_priv=NULL",
      "local_infile=0",
      "character-set-server=utf8mb4",
      "collation-server=utf8mb4_0900_ai_ci",
      ...memory,
      "",
    ].join("\n");

    writeFileSync(configFile, settings, "utf8");
  }

  private async start(): Promise<void> {
    if (supervisor.isRunning(ENGINE_ID)) return;

    const { configFile, packDir } = this.paths();
    supervisor.spawnEngineProcess({
      engineId: ENGINE_ID,
      executable: this.resolveBinary("mysqld"),
      args: [
        `--defaults-file=${configFile}`,
        ...(process.platform === "win32" ? ["--console"] : []),
      ],
      cwd: packDir,
      port: this.serverPort,
      env: { MYSQL_HOME: packDir },
    });

    const ready = await waitFor(
      async () =>
        (await this.canConnect(this.rootPassword)) ||
        (await this.canConnect("")),
      90,
      500,
    );
    if (!ready) {
      throw new Error(
        `MySQL did not become ready on 127.0.0.1:${this.serverPort}. Check the engine log.`,
      );
    }

    if (!(await this.canConnect(this.rootPassword))) {
      const bootstrap = await this.connectAsRoot("");
      await bootstrap.query(
        `ALTER USER 'root'@'localhost' IDENTIFIED BY '${this.rootPassword}'`,
      );
      await bootstrap.query(
        `CREATE USER IF NOT EXISTS 'root'@'127.0.0.1' IDENTIFIED BY '${this.rootPassword}'`,
      );
      await bootstrap.query(
        `GRANT ALL PRIVILEGES ON *.* TO 'root'@'127.0.0.1' WITH GRANT OPTION`,
      );
      await bootstrap.query("FLUSH PRIVILEGES");
      await bootstrap.end();
    }
  }

  private async canConnect(password: string): Promise<boolean> {
    try {
      const mysql = loadMysqlModule();
      const connection = await mysql.createConnection(
        this.connectionOptions("root", password, "mysql"),
      );
      await connection.query("SELECT 1");
      await connection.end();
      return true;
    } catch {
      return false;
    }
  }

  private connectionOptions(
    user: string,
    password: string,
    database?: string,
  ): ConnectionOptions {
    return {
      host: "127.0.0.1",
      port: this.serverPort,
      user,
      password,
      database,
      connectTimeout: 5000,
      multipleStatements: true,
    };
  }

  private connectAsRoot(password: string): Promise<Connection> {
    return loadMysqlModule().createConnection(
      this.connectionOptions("root", password),
    );
  }

  public async connect(): Promise<void> {
    await this.initialize();
    await this.start();

    this.admin = await this.connectAsRoot(this.rootPassword);
    this.session = null;
    this.database = null;
  }

  private async closeSession(): Promise<void> {
    if (this.session !== null) {
      try {
        await this.session.end();
      } catch {}
      this.session = null;
    }
    this.database = null;
  }

  public async disconnect(): Promise<void> {
    await this.closeSession();
    if (this.admin !== null) {
      try {
        await this.admin.query("SHUTDOWN");
      } catch {}
      try {
        await this.admin.end();
      } catch {}
      this.admin = null;
    }
    await waitFor(
      () => Promise.resolve(!supervisor.isRunning(ENGINE_ID)),
      20,
      250,
    );
    await supervisor.stopCurrent();
  }

  public async execute(
    sql: string,
    options?: SqlOptions,
  ): Promise<SqlResult[]> {
    if (this.admin === null) {
      throw new Error("MySQL is not connected.");
    }
    return this.executeOnConnection(
      this.session ?? this.admin,
      sql,
      options,
      true,
    );
  }

  private async executeOnConnection(
    connection: Connection,
    sql: string,
    options?: SqlOptions,
    allowControl = false,
  ): Promise<SqlResult[]> {
    const started = performance.now();
    const split = splitScript(sql, "mysql");
    if (split.error !== undefined) {
      return [emptyResult(0, started, split.error)];
    }
    const statements = split.statements.length > 0 ? split.statements : [sql];
    const timeoutMs = options?.timeoutMs ?? 0;
    const maxRows = options?.maxRows ?? DEFAULT_MAX_ROWS;
    let timer: NodeJS.Timeout | null = null;
    if (timeoutMs > 0 && allowControl) {
      timer = setTimeout(() => {
        void this.cancel();
      }, timeoutMs);
    }

    const results: SqlResult[] = [];
    let currentConnection = connection;

    try {
      for (const statement of statements) {
        const stmtStart = performance.now();
        if (allowControl) {
          const useTarget = parseUseStatement(statement);
          if (useTarget !== null) {
            try {
              await this.useDatabase(useTarget);
              if (this.session !== null) {
                currentConnection = this.session;
              }
              results.push(
                emptyResult(
                  results.length,
                  stmtStart,
                  undefined,
                  `Switched database to "${useTarget}".`,
                ),
              );
            } catch (error) {
              results.push(
                emptyResult(
                  results.length,
                  stmtStart,
                  errorMessage(error),
                ),
              );
            }
            continue;
          }

          const created = parseCreateDatabase(statement);
          if (created !== null && this.admin !== null) {
            try {
              const dbName = normalizeDbName(created.name);
              const suffix = created.tail.length > 0 ? ` ${created.tail}` : "";
              await this.admin.query(
                (created.ifClause
                  ? `CREATE DATABASE IF NOT EXISTS \`${dbName}\``
                  : `CREATE DATABASE \`${dbName}\``) + suffix,
              );
              if (this.session === null) {
                await this.useDatabase(dbName);
                if (this.session !== null) {
                  currentConnection = this.session;
                }
              }
              results.push(
                emptyResult(
                  results.length,
                  stmtStart,
                  undefined,
                  `Database "${dbName}" created.`,
                ),
              );
            } catch (error) {
              results.push(
                emptyResult(
                  results.length,
                  stmtStart,
                  errorMessage(error),
                ),
              );
            }
            continue;
          }

          const dropped = parseDropDatabase(statement);
          if (dropped !== null && this.admin !== null) {
            try {
              const dbName = normalizeDbName(dropped.name);
              if (SYSTEM_SCHEMAS.has(dbName.toLowerCase())) {
                throw new Error(`Cannot drop system schema "${dbName}".`);
              }
              if (this.database?.toLowerCase() === dbName.toLowerCase()) {
                await this.closeSession();
                currentConnection = this.admin;
              }
              await this.admin.query(
                dropped.ifClause
                  ? `DROP DATABASE IF EXISTS \`${dbName}\``
                  : `DROP DATABASE \`${dbName}\``,
              );
              results.push(
                emptyResult(
                  results.length,
                  stmtStart,
                  undefined,
                  `Database "${dbName}" removed.`,
                ),
              );
            } catch (error) {
              results.push(
                emptyResult(
                  results.length,
                  stmtStart,
                  errorMessage(error),
                ),
              );
            }
            continue;
          }

          if (this.session === null && !isScalarReadOnly(statement, true)) {
            results.push(
              emptyResult(results.length, stmtStart, NO_DATABASE_ERROR),
            );
            continue;
          }
        }

        try {
          const [rawResults, rawFields] =
            await currentConnection.query(statement);
          const elapsed = Math.round(performance.now() - stmtStart);
          const isMulti =
            Array.isArray(rawResults) &&
            Array.isArray(rawFields) &&
            rawFields.some((f) => Array.isArray(f) || f === undefined);
          const resultSets = isMulti
            ? (rawResults as unknown[])
            : [rawResults];
          const fieldSets = (
            isMulti ? rawFields : [rawFields]
          ) as Array<FieldPacket[] | undefined>;

          for (let index = 0; index < resultSets.length; index += 1) {
            const item = resultSets[index];
            if (Array.isArray(item)) {
              const rows = item as RowDataPacket[];
              const columns = (fieldSets[index] ?? []).map(
                (field) => field.name,
              );
              results.push({
                columns,
                rows: rows
                  .slice(0, maxRows)
                  .map((row) => formatSqlRow(row as Record<string, unknown>)),
                rowsAffected: 0,
                executionTimeMs: elapsed,
                isSelect: true,
                statementIndex: results.length,
              });
            } else {
              const header = (item ?? {}) as { affectedRows?: number };
              results.push({
                columns: [],
                rows: [],
                rowsAffected: header.affectedRows ?? 0,
                executionTimeMs: elapsed,
                isSelect: false,
                statementIndex: results.length,
              });
            }
          }
        } catch (error) {
          results.push(
            emptyResult(
              results.length,
              stmtStart,
              errorMessage(error),
            ),
          );
        }
      }

      if (allowControl && this.session !== null) {
        try {
          const [dbRows] = await this.session.query<RowDataPacket[]>(
            "SELECT DATABASE() AS db",
          );
          const activeDb = (dbRows[0] as { db?: string | null } | undefined)
            ?.db;
          if (typeof activeDb === "string" && activeDb.length > 0) {
            this.database = activeDb;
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
      label: "MySQL",
      setupSql,
      sql,
      createDb: async (tempDb) => {
        await this.admin!.query(`CREATE DATABASE \`${tempDb}\``);
      },
      openConn: (tempDb) =>
        loadMysqlModule().createConnection(
          this.connectionOptions("root", this.rootPassword, tempDb),
        ),
      closeConn: (conn) => conn.end(),
      execOnConn: (conn, query, options) =>
        this.executeOnConnection(conn, query, options),
      dropDb: async (tempDb) => {
        await this.admin!.query(`DROP DATABASE IF EXISTS \`${tempDb}\``);
      },
    });
  }

  public async cancel(): Promise<void> {
    if (this.admin === null || this.session === null) return;
    const threadId = this.session.threadId;
    if (typeof threadId === "number" && threadId > 0) {
      try {
        await this.admin.query(`KILL QUERY ${threadId}`);
      } catch {}
    }
  }

  public async getSchema(): Promise<TableInfo[]> {
    if (this.session === null || this.database === null) return [];

    const [tables] = await this.session.query<RowDataPacket[]>(
      `SELECT table_name AS table_name FROM information_schema.tables
       WHERE table_schema = ? AND table_type = 'BASE TABLE'
       ORDER BY table_name`,
      [this.database],
    );

    const schema: TableInfo[] = [];

    for (const table of tables) {
      const name = String(table.table_name);
      const [columns] = await this.session.query<RowDataPacket[]>(
        `SELECT ordinal_position AS cid, column_name AS name, column_type AS type,
                is_nullable AS is_nullable, column_default AS default_value,
                column_key AS key_type, extra AS extra
         FROM information_schema.columns
         WHERE table_schema = ? AND table_name = ?
         ORDER BY ordinal_position`,
        [this.database, name],
      );

      const mapped = columns.map((column) => ({
        cid: Number(column.cid),
        name: String(column.name),
        type: String(column.type),
        notNull: column.is_nullable === "NO",
        defaultValue: column.default_value,
        primaryKey: column.key_type === "PRI",
        autoIncrement: /auto_increment/i.test(String(column.extra ?? "")),
      }));

      const [keyRows] = await this.session.query<RowDataPacket[]>(
        `SELECT column_name AS from_column,
                referenced_table_name AS target_table,
                referenced_column_name AS target_column
         FROM information_schema.key_column_usage
         WHERE table_schema = ? AND table_name = ?
           AND referenced_table_name IS NOT NULL`,
        [this.database, name],
      );

      let sampleRows: Record<string, unknown>[] = [];
      try {
        const [sample] = await this.session.query<RowDataPacket[]>(
          `SELECT * FROM \`${name.replace(/`/g, "``")}\` LIMIT 5`,
        );
        sampleRows = sample.map((row) =>
          formatSqlRow(row as Record<string, unknown>),
        );
      } catch {}

      const primary = mapped
        .filter((column) => column.primaryKey)
        .map((column) => column.name);

      schema.push({
        name,
        columns: mapped,
        sampleRows,
        primaryKey: primary.length > 0 ? primary : undefined,
        foreignKeys: keyRows.map((row) => ({
          from: String(row.from_column),
          table: String(row.target_table),
          to: String(row.target_column),
        })),
      });
    }

    return schema;
  }

  public async listDatabases(): Promise<string[]> {
    const conn = this.session ?? this.admin;
    if (conn === null) return [];
    try {
      const [rows] = await conn.query<RowDataPacket[]>("SHOW DATABASES");
      return rows
        .map((row) => String(Object.values(row)[0]))
        .filter((name) => !SYSTEM_SCHEMAS.has(name.toLowerCase()));
    } catch {
      return [];
    }
  }

  public async useDatabase(name: string): Promise<void> {
    const dbName = normalizeDbName(name);
    if (this.session !== null) {
      await this.session.query(`USE \`${dbName.replace(/`/g, "``")}\``);
    } else {
      this.session = await loadMysqlModule().createConnection(
        this.connectionOptions("root", this.rootPassword, dbName),
      );
    }
    this.database = dbName;
  }

  public async initializeDatabase(
    setupSql?: string,
    name?: string,
    reset = false,
  ): Promise<void> {
    if (this.admin === null) {
      await this.connect();
    }
    const target = name?.trim() || this.database;
    if (!target) {
      throw new Error(NO_DATABASE_ERROR);
    }
    const dbName = normalizeDbName(target);
    if (reset) {
      if (this.database?.toLowerCase() === dbName.toLowerCase()) {
        await this.closeSession();
      }
      await this.admin!.query(`DROP DATABASE IF EXISTS \`${dbName}\``);
    }
    await this.admin!.query(`CREATE DATABASE IF NOT EXISTS \`${dbName}\``);
    await this.useDatabase(dbName);
    await seedDatabaseIfNeeded(this, setupSql, reset);
  }

  public currentDatabase(): string | null {
    return this.database;
  }

  public async healthCheck(): Promise<boolean> {
    const conn = this.session ?? this.admin;
    if (conn === null) return this.canConnect(this.rootPassword);
    try {
      const [rows] = await conn.query<RowDataPacket[]>("SELECT 1 AS ok");
      return (rows[0] as { ok?: number } | undefined)?.ok === 1;
    } catch {
      return false;
    }
  }
}
