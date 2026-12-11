import type * as ReactType from "react";
import type { AssistantPageContext } from "../agent/tools";

export const ADDON_ID = "com.logixzen.ai-assistant";

interface HostUiPrimitives {
  Button: ReactType.ComponentType<Record<string, unknown>>;
  Textarea: ReactType.ComponentType<Record<string, unknown>>;
  Markdown: ReactType.ComponentType<{ text: string; className?: string }>;
  BrandMark?: ReactType.ComponentType<{ className?: string; size?: number }>;
}

export interface AddonHostGlobal {
  apiVersion: 1;
  react: typeof ReactType;
  jsxRuntime: unknown;
  ui: HostUiPrimitives;
  invoke: <T = unknown>(id: string, channel: string, payload?: unknown) => Promise<T>;
  onEvent?: (
    id: string,
    channel: string,
    callback: (payload: unknown) => void,
  ) => () => void;
  register: (
    id: string,
    reactVersion: string,
    registrations: Array<{
      slot: "ai.drawer";
      order?: number;
      render: (context: AssistantPageContext) => ReactType.ReactNode;
    }>,
  ) => void;
  log: (id: string, level: "info" | "warn" | "error", message: string) => void;
}

export function getAddonHost(): AddonHostGlobal {
  const host = (
    window as unknown as { __LOGIXZEN_ADDON_HOST__?: AddonHostGlobal }
  ).__LOGIXZEN_ADDON_HOST__;
  if (host === undefined) {
    throw new Error("LogixZen add-on host is unavailable.");
  }
  return host;
}

export function invokeAi<T = unknown>(
  channel: string,
  payload?: unknown,
): Promise<T> {
  return getAddonHost().invoke<T>(ADDON_ID, channel, payload);
}

export function onAiEvent<T = unknown>(
  channel: string,
  callback: (payload: T) => void,
): () => void {
  const host = getAddonHost();
  if (typeof host.onEvent !== "function") {
    return () => {};
  }
  return host.onEvent(ADDON_ID, channel, (payload) => callback(payload as T));
}
