export type AddonPermission =
  | "network"
  | "secrets"
  | "storage"
  | "notifications";

export type AddonKind = "feature" | "driver";

type AddonLifecycleState = "active" | "disabled" | "failed";

export const ASSISTANT_ADDON_ID = "com.logixzen.ai-assistant";

const OFFICIAL_ADDONS_BASE_URL =
  "https://raw.githubusercontent.com/Mantu01/logixzen/main/docs/desktop/addons";

export const OFFICIAL_ASSISTANT_URL = `${OFFICIAL_ADDONS_BASE_URL}/com.logixzen.ai-assistant.lzxaddon`;

export const OFFICIAL_ADDONS_CATALOG_URL = `${OFFICIAL_ADDONS_BASE_URL}/catalog.json`;

export type SlotName = "ai.drawer";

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
