import {
  existsSync,
  mkdirSync,
  readFileSync,
  rmSync,
  unlinkSync,
  writeFileSync,
} from "node:fs";
import { join } from "node:path";
import { createConnection } from "node:net";
import type { EngineDialect } from "../../../shared/engines";
import type {
  SqlResult,
  TableInfo,
} from "../../../shared/desktop-api";
import {
  ensureEngineInstanceDirs,
  getInstanceConfigDir,
  getInstanceDataDir,
  getInstanceLogsDir,
  getPacksDir,
} from "../paths";
import { getPackage, memoryProfile } from "../catalog";
import { formatSqlRow } from "../value-formatter";
import { findExecutable, generateSecret, packRoot, waitFor } from "../util";
import {
  addGroupedSet,
  buildTableInfos,
  loadDriverModuleAsync,
  normalizeDbName,
  pushGrouped,
  readRuntimePort,
  readSecretOrEmpty,
  runPackageBinary,
  ServerDriverBase,
  writeRuntimePort,
} from "./base";
import { findFreePort, supervisor } from "../supervisor";
import { storeSecret } from "../../secrets";

const ADMIN_USER = "postgres";
const ADMIN_SECRET = "engine:postgres:admin";

interface PgQueryResult {
  fields: Array<{ name: string }>;
  rows: Array<Record<string, unknown>>;
  rowCount: number | null;
}

interface Client {
  connect: () => Promise<void>;
  end: () => Promise<void>;
  query: (sql: string, params?: unknown[]) => Promise<PgQueryResult>;
}

interface ClientConfig {
  host: string;
  port: number;
  database: string;
  user?: string;
  password?: string;
  ssl: boolean;
  connectionTimeoutMillis: number;
  application_name: string;
}

interface PgModule {
  Client: new (config: ClientConfig) => Client;
}

function loadPgModuleAsync(): Promise<PgModule> {
  return loadDriverModuleAsync<PgModule>("com.logixzen.driver-postgres");
}

export class PostgresDriver extends ServerDriverBase<Client> {
  readonly dialect: EngineDialect = "postgres";
  protected readonly engineLabel = "PostgreSQL";
  protected override useCancelTimer = true;
  protected override rejectUseError = (name: string) =>
    `PostgreSQL does not support USE. Use \\c ${name} or \\connect ${name}.`;
  protected override parseConnect = true;
  private serverPort = 5432;
  private adminPassword = "";

  public get port(): number {
    return this.serverPort;
  }

  private paths(): {
    dataDir: string;
    configDir: string;
    logsDir: string;
    packDir: string;
  } {
    const version = getPackage("postgres")?.version ?? "18.7.0";
    ensureEngineInstanceDirs("postgres");
    return {
      dataDir: getInstanceDataDir("postgres"),
      configDir: getInstanceConfigDir("postgres"),
      logsDir: getInstanceLogsDir("postgres"),
      packDir: packRoot(getPacksDir("postgres", version)),
    };
  }

  private resolveBinary(name: string): string {
    const { packDir } = this.paths();
    const found = findExecutable(packDir, name);
    if (found === null) {
      throw new Error(
        `PostgreSQL package is incomplete: ${name} was not found. Repair the engine from Databases.`,
      );
    }
    return found;
  }

  private async initialize(): Promise<void> {
    const { dataDir, configDir } = this.paths();
    const configFile = join(dataDir, "postgresql.conf");
    const port = readRuntimePort(configDir);
    const initialized =
      existsSync(join(dataDir, "PG_VERSION")) &&
      existsSync(configFile) &&
      port !== null;

    if (initialized) {
      this.serverPort = port;
      this.adminPassword = await readSecretOrEmpty(ADMIN_SECRET);
      if (this.adminPassword.length === 0) {
        throw new Error(
          "PostgreSQL credentials for this instance are missing. Use Repair in Databases to re-initialize it.",
        );
      }
      return;
    }

    rmSync(dataDir, { recursive: true, force: true });
    mkdirSync(dataDir, { recursive: true, mode: 0o700 });
    this.adminPassword = generateSecret();
    await storeSecret(ADMIN_SECRET, this.adminPassword);

    const passwordFile = join(configDir, "initdb.pw");
    writeFileSync(passwordFile, this.adminPassword, {
      encoding: "utf8",
      mode: 0o600,
    });

    try {
      await runPackageBinary(
        this.resolveBinary("initdb"),
        [
          "-D",
          dataDir,
          "-U",
          ADMIN_USER,
          "-A",
          "scram-sha-256",
          "-E",
          "UTF8",
          "--locale=C",
          `--pwfile=${passwordFile}`,
        ],
        "initdb",
        { timeoutMs: 300000 },
      );
    } finally {
      if (existsSync(passwordFile)) {
        try {
          unlinkSync(passwordFile);
        } catch {}
      }
    }

    this.serverPort = await findFreePort(5432);
    writeRuntimePort(configDir, this.serverPort);

    const profile = memoryProfile();
    const memory =
      profile === "low"
        ? [
            "shared_buffers = 32MB",
            "max_connections = 20",
            "work_mem = 4MB",
            "maintenance_work_mem = 32MB",
            "effective_cache_size = 256MB",
          ]
        : [
            "shared_buffers = 128MB",
            "max_connections = 50",
            "work_mem = 8MB",
            "maintenance_work_mem = 64MB",
            "effective_cache_size = 1GB",
          ];

    const settings = [
      "",
      "listen_addresses = '127.0.0.1'",
      `port = ${this.serverPort}`,
      ...(process.platform === "darwin" ? ["unix_socket_directories = ''"] : []),
      "logging_collector = off",
      "log_min_messages = warning",
      ...memory,
      "",
    ].join("\n");

    const existing = existsSync(configFile)
      ? readFileSync(configFile, "utf8")
      : "";
    writeFileSync(configFile, `${existing}\n${settings}`, "utf8");
  }

  private async start(): Promise<void> {
    if (supervisor.isRunning("postgres")) return;
    const { dataDir, logsDir } = this.paths();
    supervisor.spawnEngineProcess({
      engineId: "postgres",
      executable: this.resolveBinary("postgres"),
      args: ["-D", dataDir, "-p", String(this.serverPort)],
      cwd: dataDir,
      port: this.serverPort,
      env: { PGDATA: dataDir },
    });

    const ready = await waitFor(() => this.ping(), 60, 500);
    if (!ready) {
      const logPath = join(logsDir, "engine.log");
      throw new Error(
        `PostgreSQL did not become ready on 127.0.0.1:${this.serverPort}. See ${logPath}.`,
      );
    }
  }

  private clientOptions(database: string): ClientConfig {
    return {
      host: "127.0.0.1",
      port: this.serverPort,
      database,
      ssl: false,
      connectionTimeoutMillis: 5000,
      application_name: "logixzen",
    };
  }

  private ping(): Promise<boolean> {
    return new Promise((resolve) => {
      const socket = createConnection({
        host: "127.0.0.1",
        port: this.serverPort,
      });
      const settle = (value: boolean): void => {
        socket.destroy();
        resolve(value);
      };
      socket.setTimeout(2000);
      socket.once("connect", () => settle(true));
      socket.once("timeout", () => settle(false));
      socket.once("error", () => settle(false));
    });
  }

  public async connect(): Promise<void> {
    await this.initialize();
    await this.start();

    const { Client } = await loadPgModuleAsync();
    this.admin = new Client({
      ...this.clientOptions("postgres"),
      user: ADMIN_USER,
      password: this.adminPassword,
    });
    await this.admin.connect();
    this.session = null;
    this.database = null;
  }

  protected closeConn(conn: Client): Promise<void> {
    return conn.end();
  }

  protected override async afterDisconnect(): Promise<void> {
    const { dataDir } = this.paths();
    await supervisor.stopCurrent(async () => {
      await runPackageBinary(
        this.resolveBinary("pg_ctl"),
        ["-D", dataDir, "stop", "-m", "fast", "-w", "-t", "15"],
        "pg_ctl",
        { timeoutMs: 20000 },
      );
    });
  }

  protected async createControlDb(
    dbName: string,
    created: { ifClause: boolean; tail: string },
  ): Promise<void> {
    if (created.ifClause) {
      throw new Error(
        `syntax error at or near "NOT": PostgreSQL does not support CREATE DATABASE IF NOT EXISTS. Use CREATE DATABASE ${dbName}.`,
      );
    }
    const exists = await this.admin!.query(
      "SELECT 1 FROM pg_database WHERE datname = $1",
      [dbName],
    );
    if (exists.rows.length > 0) {
      throw new Error(`Database "${dbName}" already exists.`);
    }
    const suffix = created.tail.length > 0 ? ` ${created.tail}` : "";
    await this.admin!.query(`CREATE DATABASE "${dbName}"${suffix}`);
  }

  protected async dropControlDb(
    dbName: string,
    dropped: { ifClause: boolean; tail: string },
  ): Promise<void> {
    const suffix = dropped.tail.length > 0 ? ` ${dropped.tail}` : "";
    await this.admin!.query(
      (dropped.ifClause
        ? `DROP DATABASE IF EXISTS "${dbName}"`
        : `DROP DATABASE "${dbName}"`) + suffix,
    );
  }

  protected override readonly protectedInitDb = "postgres";

  protected override validateDropDb(dbName: string): string | null {
    return dbName === "postgres" ? 'Cannot drop system database "postgres".' : null;
  }

  protected async execStatement(
    client: Client,
    statement: string,
    maxRows: number,
    stmtStart: number,
  ): Promise<SqlResult[]> {
    const response = (await client.query(statement)) as
      | PgQueryResult
      | PgQueryResult[];
    const elapsed = Math.round(performance.now() - stmtStart);
    const batch = Array.isArray(response) ? response : [response];
    return batch.map((item) => {
      const columns = item.fields.map((field: { name: string }) => field.name);
      return {
        columns,
        rows: item.rows
          .slice(0, maxRows)
          .map((row: Record<string, unknown>) => formatSqlRow(row)),
        rowsAffected: item.rowCount ?? 0,
        executionTimeMs: elapsed,
        isSelect: columns.length > 0,
        statementIndex: 0,
      };
    });
  }

  protected async createTempDb(tempDb: string): Promise<void> {
    await this.admin!.query(`CREATE DATABASE "${tempDb}"`);
  }

  protected async openTempConn(tempDb: string): Promise<Client> {
    const { Client } = await loadPgModuleAsync();
    const tempClient = new Client({
      ...this.clientOptions(tempDb),
      user: ADMIN_USER,
      password: this.adminPassword,
    });
    await tempClient.connect();
    return tempClient;
  }

  protected async dropTempDb(tempDb: string): Promise<void> {
    await this.admin!.query(`DROP DATABASE IF EXISTS "${tempDb}" WITH (FORCE)`);
  }

  protected override async cancelActive(): Promise<void> {
    if (this.admin === null || this.session === null) return;
    const backendPid = (this.session as unknown as { processID?: number })
      .processID;
    if (typeof backendPid === "number" && backendPid > 0) {
      try {
        await this.admin.query("SELECT pg_cancel_backend($1)", [backendPid]);
      } catch {}
    }
  }

  protected async ensureInitDb(dbName: string): Promise<void> {
    const exists = await this.admin!.query(
      "SELECT 1 FROM pg_database WHERE datname = $1",
      [dbName],
    );
    if (exists.rows.length === 0) {
      await this.admin!.query(`CREATE DATABASE "${dbName}"`);
    }
  }

  public async getSchema(): Promise<TableInfo[]> {
    if (this.session === null) return [];

    const tables = await this.session.query(
      `SELECT table_name FROM information_schema.tables
       WHERE table_schema = current_schema() AND table_type = 'BASE TABLE'
       ORDER BY table_name`,
    );
    if (tables.rows.length === 0) return [];

    const columnsRes = await this.session.query(
      `SELECT table_name, ordinal_position AS cid, column_name AS name, data_type AS type,
              is_nullable, column_default AS default_value, is_identity
       FROM information_schema.columns
       WHERE table_schema = current_schema()
       ORDER BY table_name, ordinal_position`,
    );

    const pkRes = await this.session.query(
      `SELECT tc.table_name, kcu.column_name
       FROM information_schema.table_constraints tc
       JOIN information_schema.key_column_usage kcu
         ON tc.constraint_name = kcu.constraint_name
        AND tc.table_schema = kcu.table_schema
       WHERE tc.constraint_type = 'PRIMARY KEY'
         AND tc.table_schema = current_schema()`,
    );

    const fkRes = await this.session.query(
      `SELECT tc.table_name,
              kcu.column_name AS from_column,
              ccu.table_name AS target_table,
              ccu.column_name AS target_column
       FROM information_schema.table_constraints tc
       JOIN information_schema.key_column_usage kcu
         ON tc.constraint_name = kcu.constraint_name
        AND tc.table_schema = kcu.table_schema
       JOIN information_schema.constraint_column_usage ccu
         ON ccu.constraint_name = tc.constraint_name
        AND ccu.table_schema = tc.table_schema
       WHERE tc.constraint_type = 'FOREIGN KEY'
         AND tc.table_schema = current_schema()`,
    );

    const pkByTable = new Map<string, Set<string>>();
    for (const row of pkRes.rows) {
      addGroupedSet(pkByTable, String(row.table_name), String(row.column_name));
    }

    const colsByTable = new Map<string, TableInfo["columns"]>();
    for (const row of columnsRes.rows) {
      const tbl = String(row.table_name);
      const colName = String(row.name);
      pushGrouped(colsByTable, tbl, {
        cid: Number(row.cid),
        name: colName,
        type: String(row.type),
        notNull: row.is_nullable === "NO",
        defaultValue: row.default_value,
        primaryKey: pkByTable.get(tbl)?.has(colName) ?? false,
        autoIncrement:
          row.is_identity === "YES" ||
          /nextval\(/i.test(String(row.default_value ?? "")),
      });
    }

    const fkByTable = new Map<string, TableInfo["foreignKeys"]>();
    for (const row of fkRes.rows) {
      pushGrouped(fkByTable, String(row.table_name), {
        from: String(row.from_column),
        table: String(row.target_table),
        to: String(row.target_column),
      });
    }

    return buildTableInfos(
      (tables.rows as Array<{ table_name: string }>).map((r) => r.table_name),
      colsByTable,
      fkByTable,
    );
  }

  public async listDatabases(): Promise<string[]> {
    const client = this.session ?? this.admin;
    if (client === null) return [];
    try {
      const result = await client.query(
        "SELECT datname FROM pg_database WHERE datistemplate = false AND datname NOT IN ('postgres', 'template0', 'template1') ORDER BY datname",
      );
      return result.rows.map((row) => String(row.datname));
    } catch {
      return [];
    }
  }

  public async useDatabase(name: string): Promise<void> {
    const dbName = normalizeDbName(name);
    if (this.database === dbName && this.session !== null) return;
    const { Client } = await loadPgModuleAsync();
    const nextClient = new Client({
      ...this.clientOptions(dbName),
      user: ADMIN_USER,
      password: this.adminPassword,
    });
    await nextClient.connect();
    const previousClient = this.session;
    this.session = nextClient;
    this.database = dbName;
    if (previousClient !== null) {
      try {
        await previousClient.end();
      } catch {}
    }
  }
}
