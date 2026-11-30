import type * as ReactType from "react";
import type { AssistantPageContext } from "../agent/tools";

export const ADDON_ID = "com.logixzen.ai-assistant";

export interface HostUiPrimitives {
  Button: ReactType.ComponentType<Record<string, unknown>>;
  Badge: ReactType.ComponentType<Record<string, unknown>>;
  Card: ReactType.ComponentType<Record<string, unknown>>;
  CardAction: ReactType.ComponentType<Record<string, unknown>>;
  CardContent: ReactType.ComponentType<Record<string, unknown>>;
  CardDescription: ReactType.ComponentType<Record<string, unknown>>;
  CardHeader: ReactType.ComponentType<Record<string, unknown>>;
  CardTitle: ReactType.ComponentType<Record<string, unknown>>;
  Input: ReactType.ComponentType<Record<string, unknown>>;
  Label: ReactType.ComponentType<Record<string, unknown>>;
  Select: ReactType.ComponentType<Record<string, unknown>>;
  SelectContent: ReactType.ComponentType<Record<string, unknown>>;
  SelectGroup?: ReactType.ComponentType<Record<string, unknown>>;
  SelectItem: ReactType.ComponentType<Record<string, unknown>>;
  SelectTrigger: ReactType.ComponentType<Record<string, unknown>>;
  SelectValue: ReactType.ComponentType<Record<string, unknown>>;
  Separator: ReactType.ComponentType<Record<string, unknown>>;
  Switch: ReactType.ComponentType<Record<string, unknown>>;
  Textarea: ReactType.ComponentType<Record<string, unknown>>;
}

export interface AddonHostGlobal {
  apiVersion: 1;
  react: typeof ReactType;
  jsxRuntime: unknown;
  ui: HostUiPrimitives;
  invoke: <T = unknown>(id: string, channel: string, payload?: unknown) => Promise<T>;
  register: (
    id: string,
    reactVersion: string,
    registrations: Array<{
      slot: "ai.drawer" | "settings.sections";
      order?: number;
      render: (context: AssistantPageContext) => ReactType.ReactNode;
    }>,
  ) => void;
  log: (id: string, level: "info" | "warn" | "error", message: string) => void;
}

export function getAddonHost(): AddonHostGlobal {
  const host = (window as unknown as { __LOGIXZEN_ADDON_HOST__?: AddonHostGlobal })
    .__LOGIXZEN_ADDON_HOST__;
  if (host === undefined) {
    throw new Error("LogixZen add-on host is unavailable.");
  }
  return host;
}

export function invokeAi<T = unknown>(channel: string, payload?: unknown): Promise<T> {
  return getAddonHost().invoke<T>(ADDON_ID, channel, payload);
}
