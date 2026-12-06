import type { TableInfo } from "./desktop-api";
import type { EngineDialect } from "./engines";

interface AssistantNoteSnapshot {
  id: string;
  title: string;
  category: string;
  content: string;
}

interface AssistantQuestionSnapshot {
  id: string;
  topicId: string;
  title: string;
  type: string;
  difficulty: string;
  description: string;
  datasetId: string;
  hints: string[];
  points: number;
  starterSql?: string;
  explanation?: unknown;
}

export type AddonPermission =
  | "network"
  | "secrets"
  | "storage"
  | "notifications";

export type AddonKind = "feature" | "driver";

export type AddonLifecycleState = "active" | "disabled" | "failed";

export const ASSISTANT_ADDON_ID = "com.logixzen.ai-assistant";

const OFFICIAL_ADDONS_BASE_URL =
  "https://raw.githubusercontent.com/Mantu01/logixzen/main/docs/desktop/addons";

export const OFFICIAL_ASSISTANT_URL = `${OFFICIAL_ADDONS_BASE_URL}/com.logixzen.ai-assistant.lzxaddon`;

export const OFFICIAL_ADDONS_CATALOG_URL = `${OFFICIAL_ADDONS_BASE_URL}/catalog.json`;

export type SlotName = "ai.drawer";

export interface AssistantModelOption {
  id: string;
  name: string;
  providerName?: string;
  isDefault?: boolean;
}

export interface AssistantReadQueryResult {
  columns: string[];
  rows: Record<string, unknown>[];
  rowCount: number;
  executionTimeMs: number;
}

export interface AssistantPageContext {
  page: "editor" | "schema" | "practice" | "notes";
  open: boolean;
  onClose: () => void;
  dialect: EngineDialect;
  engineName: string;
  databaseName: string | null;
  selectedModelId?: string;
  models?: AssistantModelOption[];
  onSelectModel?: (modelId: string) => void;
  onOpenSettings?: () => void;
  applySql?: (sql: string, mode?: "replace" | "insert" | "new-tab") => void;
  runSqlInWorkspace?: (sql: string) => void;
  getSchemaSummary: () => TableInfo[];
  getProgressSummary?: () => { solved: number; points: number; streak: number };
  sampleTableRows?: (
    table: string,
    limit: number,
  ) => Promise<{ columns: string[]; rows: Record<string, unknown>[] }>;
  runReadQuery?: (sql: string) => Promise<AssistantReadQueryResult>;
  listNotes?: () => AssistantNoteSnapshot[];
  editor?: {
    fileName: string;
    sql: string;
    lastError: string | null;
    recentQueries: () => string[];
  };
  schema?: {
    selectedTable: string | null;
    viewMode: "diagram" | "tables";
  };
  practice?: {
    question: AssistantQuestionSnapshot;
    answer: string;
    errorMessage: string | null;
    hintsRevealed: number;
    attemptCount: number;
  };
  notes?: {
    note: AssistantNoteSnapshot | null;
    activeCategory: string;
  };
}

export interface AddonInfo {
  id: string;
  name: string;
  description: string;
  version: string;
  kind: AddonKind;
  enabled: boolean;
  state: AddonLifecycleState;
  error?: string;
  slots: SlotName[];
  permissions: AddonPermission[];
  renderer?: string;
  styles: string[];
  installedAt: string;
  updatedAt: string;
  bytesOnDisk: number;
}

export interface AddonInstallResult {
  addon: AddonInfo;
}

type AddonInstallPhase = "download" | "verify" | "extract" | "activate";

export interface AddonInstallProgress {
  id?: string;
  url?: string;
  phase: AddonInstallPhase;
  downloadedBytes: number;
  totalBytes: number;
  percent: number | null;
  determinate: boolean;
}

export interface AddonSlotContext {
  [key: string]: unknown;
}

export type SlotRenderFn = (context: AddonSlotContext) => unknown;

export interface SlotRegistration {
  slot: SlotName;
  render: SlotRenderFn;
  order?: number;
}

export interface AddonEvent {
  id: string;
  channel: string;
  payload?: unknown;
}

export interface AddonHostGlobal {
  apiVersion: 1;
  react: unknown;
  jsxRuntime: unknown;
  ui: Record<string, unknown>;
  invoke: (id: string, channel: string, payload?: unknown) => Promise<unknown>;
  onEvent?: (
    id: string,
    channel: string,
    callback: (payload: unknown) => void,
  ) => () => void;
  register: (
    id: string,
    reactVersion: string,
    registrations: SlotRegistration[],
  ) => void;
  log: (id: string, level: "info" | "warn" | "error", message: string) => void;
}
