import { existsSync, mkdirSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import type { EngineDialect } from "../../../shared/engines";
import type {
  SqlResult,
  TableInfo,
} from "../../../shared/desktop-api";
import {
  ensureEngineInstanceDirs,
  getInstanceConfigDir,
  getInstanceDataDir,
  getPacksDir,
} from "../paths";
import { getPackage, memoryProfile } from "../catalog";
import { findFreePort, supervisor } from "../supervisor";
import { storeSecret } from "../../secrets";
import { formatSqlRow } from "../value-formatter";
import {
  findExecutable,
  generateSecret,
  packRoot,
  waitFor,
} from "../util";
import {
  buildTableInfos,
  emptyResult,
  loadDriverModule,
  loadDriverModuleAsync,
  normalizeDbName,
  pushGrouped,
  readRuntimePort,
  readSecretOrEmpty,
  runPackageBinary,
  ServerDriverBase,
  writeRuntimePort,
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
  return loadDriverModule<MysqlModule>("com.logixzen.driver-mysql");
}

function loadMysqlModuleAsync(): Promise<MysqlModule> {
  return loadDriverModuleAsync<MysqlModule>("com.logixzen.driver-mysql");
}

export class MysqlDriver extends ServerDriverBase<Connection> {
  readonly dialect: EngineDialect = "mysql";
  protected readonly engineLabel = "MySQL";
  protected override useCancelTimer = true;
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

  private async initialize(): Promise<void> {
    const { dataDir, configDir, packDir, configFile } = this.paths();
    const port = readRuntimePort(configDir);
    const initialized =
      existsSync(join(dataDir, "mysql")) &&
      existsSync(configFile) &&
      port !== null;

    if (initialized) {
      this.serverPort = port;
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

    await runPackageBinary(
      this.resolveBinary("mysqld"),
      [
        "--initialize-insecure",
        `--datadir=${dataDir}`,
        `--basedir=${packDir}`,
      ],
      "MySQL mysqld",
      { cwd: packDir },
    );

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
    await loadMysqlModuleAsync();

    this.admin = await this.connectAsRoot(this.rootPassword);
    this.session = null;
    this.database = null;
  }

  protected closeConn(conn: Connection): Promise<void> {
    return conn.end();
  }

  protected override async beforeDisconnectAdmin(): Promise<void> {
    try {
      await this.admin!.query("SHUTDOWN");
    } catch {}
  }

  protected override async afterDisconnect(): Promise<void> {
    await waitFor(
      () => Promise.resolve(!supervisor.isRunning(ENGINE_ID)),
      20,
      250,
    );
    await supervisor.stopCurrent();
  }

  protected async createControlDb(
    dbName: string,
    created: { ifClause: boolean; tail: string },
  ): Promise<void> {
    const suffix = created.tail.length > 0 ? ` ${created.tail}` : "";
    await this.admin!.query(
      (created.ifClause
        ? `CREATE DATABASE IF NOT EXISTS \`${dbName}\``
        : `CREATE DATABASE \`${dbName}\``) + suffix,
    );
  }

  protected async dropControlDb(
    dbName: string,
    dropped: { ifClause: boolean },
  ): Promise<void> {
    await this.admin!.query(
      dropped.ifClause
        ? `DROP DATABASE IF EXISTS \`${dbName}\``
        : `DROP DATABASE \`${dbName}\``,
    );
  }

  protected override validateDropDb(dbName: string): string | null {
    return SYSTEM_SCHEMAS.has(dbName.toLowerCase())
      ? `Cannot drop system schema "${dbName}".`
      : null;
  }

  protected async execStatement(
    conn: Connection,
    statement: string,
    maxRows: number,
    stmtStart: number,
  ): Promise<SqlResult[]> {
    const [rawResults, rawFields] = await conn.query(statement);
    const elapsed = Math.round(performance.now() - stmtStart);
    const isMulti =
      Array.isArray(rawResults) &&
      Array.isArray(rawFields) &&
      rawFields.some((f) => Array.isArray(f) || f === undefined);
    const resultSets = isMulti ? (rawResults as unknown[]) : [rawResults];
    const fieldSets = (
      isMulti ? rawFields : [rawFields]
    ) as Array<FieldPacket[] | undefined>;
    const out: SqlResult[] = [];

    for (let index = 0; index < resultSets.length; index += 1) {
      const item = resultSets[index];
      if (Array.isArray(item)) {
        const rows = item as RowDataPacket[];
        const columns = (fieldSets[index] ?? []).map((field) => field.name);
        out.push({
          columns,
          rows: rows
            .slice(0, maxRows)
            .map((row) => formatSqlRow(row as Record<string, unknown>)),
          rowsAffected: 0,
          executionTimeMs: elapsed,
          isSelect: true,
          statementIndex: 0,
        });
      } else {
        const header = (item ?? {}) as { affectedRows?: number };
        out.push({
          columns: [],
          rows: [],
          rowsAffected: header.affectedRows ?? 0,
          executionTimeMs: elapsed,
          isSelect: false,
          statementIndex: 0,
        });
      }
    }
    return out.length > 0 ? out : [emptyResult(0, stmtStart)];
  }

  protected override async detectActiveDatabase(): Promise<string | null> {
    if (this.session === null) return null;
    const [dbRows] = await this.session.query<RowDataPacket[]>(
      "SELECT DATABASE() AS db",
    );
    const activeDb = (dbRows[0] as { db?: string | null } | undefined)?.db;
    return typeof activeDb === "string" && activeDb.length > 0 ? activeDb : null;
  }

  protected async createTempDb(tempDb: string): Promise<void> {
    await this.admin!.query(`CREATE DATABASE \`${tempDb}\``);
  }

  protected openTempConn(tempDb: string): Promise<Connection> {
    return loadMysqlModule().createConnection(
      this.connectionOptions("root", this.rootPassword, tempDb),
    );
  }

  protected async dropTempDb(tempDb: string): Promise<void> {
    await this.admin!.query(`DROP DATABASE IF EXISTS \`${tempDb}\``);
  }

  protected override async cancelActive(): Promise<void> {
    if (this.admin === null || this.session === null) return;
    const threadId = this.session.threadId;
    if (typeof threadId === "number" && threadId > 0) {
      try {
        await this.admin.query(`KILL QUERY ${threadId}`);
      } catch {}
    }
  }

  protected async ensureInitDb(dbName: string): Promise<void> {
    await this.admin!.query(`CREATE DATABASE IF NOT EXISTS \`${dbName}\``);
  }

  public async getSchema(): Promise<TableInfo[]> {
    if (this.session === null || this.database === null) return [];

    const [tables] = await this.session.query<RowDataPacket[]>(
      `SELECT table_name AS table_name FROM information_schema.tables
       WHERE table_schema = ? AND table_type = 'BASE TABLE'
       ORDER BY table_name`,
      [this.database],
    );
    if (tables.length === 0) return [];

    const [columnsRows] = await this.session.query<RowDataPacket[]>(
      `SELECT table_name AS table_name, ordinal_position AS cid, column_name AS name,
              column_type AS type, is_nullable AS is_nullable,
              column_default AS default_value, column_key AS key_type, extra AS extra
       FROM information_schema.columns
       WHERE table_schema = ?
       ORDER BY table_name, ordinal_position`,
      [this.database],
    );

    const [keyRows] = await this.session.query<RowDataPacket[]>(
      `SELECT table_name AS table_name,
              column_name AS from_column,
              referenced_table_name AS target_table,
              referenced_column_name AS target_column
       FROM information_schema.key_column_usage
       WHERE table_schema = ? AND referenced_table_name IS NOT NULL`,
      [this.database],
    );

    const colsByTable = new Map<string, TableInfo["columns"]>();
    for (const column of columnsRows) {
      pushGrouped(colsByTable, String(column.table_name), {
        cid: Number(column.cid),
        name: String(column.name),
        type: String(column.type),
        notNull: column.is_nullable === "NO",
        defaultValue: column.default_value,
        primaryKey: column.key_type === "PRI",
        autoIncrement: /auto_increment/i.test(String(column.extra ?? "")),
      });
    }

    const fkByTable = new Map<string, TableInfo["foreignKeys"]>();
    for (const row of keyRows) {
      pushGrouped(fkByTable, String(row.table_name), {
        from: String(row.from_column),
        table: String(row.target_table),
        to: String(row.target_column),
      });
    }

    return buildTableInfos(
      tables.map((table) => String(table.table_name)),
      colsByTable,
      fkByTable,
    );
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
}
