import type {
  AddonEvent,
  AddonInfo,
  AddonInstallProgress,
  AddonInstallResult,
} from "./addons";
import type { OfficialResourceFile } from "./resources";
import type {
  BridgeResult,
  EngineCatalogEntry,
  EngineOffer,
  EngineOptionId,
  EngineStorageUsage,
  InstallationRecord,
  Job,
  PlatformSnapshot,
  ProgressEvent,
  StartJobRequest,
  VerificationResult,
} from "./engines";

interface FileFilter {
  name: string;
  extensions: string[];
}

export interface OpenFileOptions {
  title?: string;
  filters?: FileFilter[];
}

export interface SaveFileOptions extends OpenFileOptions {
  defaultPath?: string;
}

export interface SqlRow {
  [key: string]: unknown;
}

export interface SqlResult {
  columns: string[];
  rows: SqlRow[];
  rowsAffected: number;
  error?: string;
  message?: string;
  statementIndex: number;
  isSelect: boolean;
  executionTimeMs: number;
}

interface ForeignKeyInfo {
  from: string;
  table: string;
  to: string;
}

export interface ColumnInfo {
  cid: number;
  name: string;
  type: string;
  notNull: boolean;
  defaultValue: unknown;
  primaryKey: boolean;
  autoIncrement?: boolean;
}

export interface TableInfo {
  name: string;
  columns: ColumnInfo[];
  sampleRows: SqlRow[];
  primaryKey?: string[];
  foreignKeys: ForeignKeyInfo[];
}

interface SetupApi {
  snapshot: () => Promise<BridgeResult<PlatformSnapshot>>;
  catalog: () => Promise<BridgeResult<EngineCatalogEntry[]>>;
  compatibility: () => Promise<BridgeResult<EngineOffer[]>>;
  installations: () => Promise<BridgeResult<InstallationRecord[]>>;
  refresh: () => Promise<BridgeResult<PlatformSnapshot>>;
  verifyConnection: (
    optionId: EngineOptionId,
  ) => Promise<BridgeResult<VerificationResult>>;
  startJob: (request: StartJobRequest) => Promise<BridgeResult<Job>>;
  cancelJob: (jobId: string) => Promise<BridgeResult<Job>>;
  cleanupJob: (jobId: string) => Promise<BridgeResult<Job>>;
  checkWaitingJob: (jobId: string) => Promise<BridgeResult<Job>>;
  confirmIrreversible: (
    jobId: string,
    proceed: boolean,
  ) => Promise<BridgeResult<Job>>;
  getJob: (jobId: string) => Promise<BridgeResult<Job | null>>;
  subscribeProgress: (callback: (event: ProgressEvent) => void) => () => void;
  switch: (optionId: EngineOptionId) => Promise<BridgeResult<Job>>;
  getActiveEngine: () => Promise<BridgeResult<EngineOptionId | null>>;
  storageUsage: () => Promise<BridgeResult<Record<string, EngineStorageUsage>>>;
  uninstall: (optionId: EngineOptionId) => Promise<BridgeResult<Job>>;
  removeData: (optionId: EngineOptionId) => Promise<BridgeResult<void>>;
}

interface AddonsApi {
  list: () => Promise<AddonInfo[]>;
  installFromUrl: (
    url: string,
    expectedSha256?: string,
  ) => Promise<AddonInstallResult>;
  enable: (id: string) => Promise<AddonInfo>;
  disable: (id: string) => Promise<AddonInfo>;
  uninstall: (id: string, purgeData?: boolean) => Promise<void>;
  invoke: (id: string, channel: string, payload?: unknown) => Promise<unknown>;
  onChanged: (callback: (addons: AddonInfo[]) => void) => () => void;
  onProgress: (
    callback: (progress: AddonInstallProgress) => void,
  ) => () => void;
  onEvent: (callback: (event: AddonEvent) => void) => () => void;
}

export interface DesktopApi {
  window: {
    minimize: () => void;
    maximize: () => void;
    close: () => void;
  };
  storage: {
    get: (key: string) => Promise<string | null>;
    set: (key: string, value: string) => Promise<void>;
    delete: (key: string) => Promise<void>;
    listPrefix: (prefix: string) => Promise<Record<string, string>>;
  };
  secrets: {
    store: (key: string, value: string) => Promise<void>;
    retrieve: (key: string) => Promise<string | null>;
    delete: (key: string) => Promise<void>;
  };
  dialog: {
    openFile: (options?: OpenFileOptions) => Promise<string | null>;
    saveFile: (options?: SaveFileOptions) => Promise<string | null>;
  };
  database: {
    initialize: (
      setupSql?: string,
      name?: string,
      reset?: boolean,
    ) => Promise<void>;
    execute: (sql: string) => Promise<SqlResult[]>;
    use: (name: string) => Promise<void>;
    list: () => Promise<string[]>;
    active: () => Promise<string | null>;
    getSchema: (force?: boolean) => Promise<TableInfo[]>;
    isolatedRun: (setupSql: string, sql: string) => Promise<SqlResult[]>;
  };
  files: {
    readText: (filePath: string) => Promise<string>;
    writeText: (filePath: string, content: string) => Promise<void>;
  };
  resources: {
    fetch: (file: OfficialResourceFile) => Promise<string>;
  };
  setup: SetupApi;
  addons: AddonsApi;
  notifications: {
    badge: (title: string, body: string) => Promise<void>;
    streak: (streak: number) => Promise<void>;
  };
  menu: {
    onNavigate: (callback: (path: string) => void) => () => void;
  };
}
