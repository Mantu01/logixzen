import type { TableInfo } from "./desktop-api";
import type { EngineDialect } from "./engines";

export interface AssistantNoteSnapshot {
  id: string;
  title: string;
  category: string;
  tags: string[];
  content: string;
}

export interface AssistantQuestionSnapshot {
  id: string;
  topicId: string;
  title: string;
  type: string;
  difficulty: string;
  description: string;
  datasetId: string;
  hints: string[];
  points: number;
  tags?: string[];
  starterSql?: string;
  explanation?: string;
}

export type AddonPermission =
  | "network"
  | "secrets"
  | "storage"
  | "notifications";

export type AddonKind = "feature" | "driver";

export type AddonLifecycleState = "active" | "disabled" | "failed";

export const ASSISTANT_ADDON_ID = "com.logixzen.ai-assistant";

export type SlotName =
  | "ai.drawer"
  | "settings.sections"
  | "editor:toolbar"
  | "editor:drawer"
  | "schema:toolbar"
  | "schema:drawer"
  | "learn:panel"
  | "learn:drawer"
  | "notes:panel"
  | "notes:drawer"
  | "settings:section"
  | "databases:banner";

export interface AssistantPageContext {
  page: "editor" | "schema" | "practice" | "notes";
  open: boolean;
  onClose: () => void;
  dialect: EngineDialect;
  engineName: string;
  databaseName: string | null;
  getSchemaSummary: () => TableInfo[];
  getProgressSummary?: () => { solved: number; points: number; streak: number };
  selectedModelId?: string;
  hideModelPicker?: boolean;
  editor?: {
    fileName: string;
    sql: string;
    lastError: string | null;
    recentQueries: () => string[];
    onInsertSql: (sql: string) => void;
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
    onInsertSql?: (sql: string) => void;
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

export type AddonInstallPhase = "download" | "verify" | "extract" | "activate";

export interface AddonInstallProgress {
  id?: string;
  url?: string;
  phase: AddonInstallPhase;
  downloadedBytes: number;
  totalBytes: number;
  percent: number | null;
  determinate: boolean;
}

export interface AddonUpdateInfo {
  id: string;
  installedVersion: string;
  latestVersion: string;
  downloadUrl: string;
  sha256: string;
  size: number;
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

export interface AddonHostGlobal {
  apiVersion: 1;
  react: unknown;
  jsxRuntime: unknown;
  ui: Record<string, unknown>;
  invoke: (id: string, channel: string, payload?: unknown) => Promise<unknown>;
  register: (
    id: string,
    reactVersion: string,
    registrations: SlotRegistration[],
  ) => void;
  log: (id: string, level: "info" | "warn" | "error", message: string) => void;
}
