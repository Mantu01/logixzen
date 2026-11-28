import type {
  AddonInfo,
  AddonInstallProgress,
  AddonInstallResult,
  AddonKind,
  AddonLifecycleState,
  AddonPermission,
  AddonUpdateInfo,
  SlotName,
} from "../../shared/addons";

export type {
  AddonInfo,
  AddonInstallProgress,
  AddonInstallResult,
  AddonKind,
  AddonLifecycleState,
  AddonPermission,
  AddonUpdateInfo,
  SlotName,
};

export interface AddonManifest {
  id: string;
  name: string;
  description: string;
  version: string;
  apiVersion: number;
  minAppVersion: string;
  kind: AddonKind;
  main?: string;
  renderer?: string;
  styles?: string[];
  slots?: SlotName[];
  permissions: AddonPermission[];
  files: Record<string, string>;
}

export interface AddonRecord {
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

export interface AddonStateFile {
  schemaVersion: 1;
  addons: AddonRecord[];
}

export interface AddonCatalogEntry {
  id: string;
  name: string;
  description: string;
  version: string;
  kind: AddonKind;
  minAppVersion: string;
  apiVersion: number;
  downloadUrl: string;
  sha256: string;
  size: number;
  slots?: SlotName[];
  permissions?: AddonPermission[];
}

export interface AddonMainHost {
  apiVersion: 1;
  id: string;
  addonPath: string;
  app: {
    version: string;
    platform: NodeJS.Platform;
    locale: string;
  };
  log: (level: "info" | "warn" | "error", message: string) => void;
  storage: {
    get: (key: string) => Promise<string | null>;
    set: (key: string, value: string) => Promise<void>;
    delete: (key: string) => Promise<void>;
  };
  secrets: {
    get: (key: string) => Promise<string | null>;
    set: (key: string, value: string) => Promise<void>;
    delete: (key: string) => Promise<void>;
  };
  net: {
    fetch: (input: string, init?: RequestInit) => Promise<Response>;
  };
  notifications: {
    notify: (title: string, body: string) => Promise<void>;
  };
  ipc: {
    handle: (
      channel: string,
      handler: (payload: unknown) => Promise<unknown> | unknown,
    ) => void;
  };
}

export interface AddonMainModule {
  activate?: (host: AddonMainHost) => Promise<void> | void;
  deactivate?: () => Promise<void> | void;
  exports?: unknown;
}
