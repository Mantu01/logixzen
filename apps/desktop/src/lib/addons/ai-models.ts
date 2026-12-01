import { useCallback, useEffect, useState } from "react";
import { ASSISTANT_ADDON_ID } from "@/shared/addons";

interface DesktopAiModel {
  id: string;
  name: string;
  model: string;
  baseUrl: string;
}

interface DesktopAiConfig {
  defaultModelId: string;
  models: DesktopAiModel[];
}

export interface DesktopAiModelView extends DesktopAiModel {
  hasKey: boolean;
  isDefault: boolean;
}

const STORAGE_KEY = "logixzen.aiModels";
const SECRET_PREFIX = "logixzen:ai:key:";

const AI_MODEL_CHANGED_EVENT = "logixzen:ai-model-changed";

const EMPTY_CONFIG: DesktopAiConfig = { defaultModelId: "", models: [] };

const listeners = new Set<() => void>();

export function isLocalBaseUrl(baseUrl: string): boolean {
  return /^http:\/\/(localhost|127\.0\.0\.1|\[::1\])(?::\d+)?(\/|$)/i.test(
    baseUrl.trim(),
  );
}

function secretKeyName(modelId: string): string {
  return `${SECRET_PREFIX}${modelId}`;
}

async function readRawConfig(): Promise<string | null> {
  try {
    const value = await window.logixzen?.storage?.get(STORAGE_KEY);
    if (typeof value === "string") return value;
  } catch {}
  try {
    return window.localStorage.getItem(STORAGE_KEY);
  } catch {
    return null;
  }
}

function parseConfig(raw: string): DesktopAiConfig {
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    return EMPTY_CONFIG;
  }
  if (parsed === null || typeof parsed !== "object") return EMPTY_CONFIG;
  const source = parsed as Partial<DesktopAiConfig>;
  const models: DesktopAiModel[] = [];
  const seen = new Set<string>();
  for (const entry of Array.isArray(source.models) ? source.models : []) {
    if (
      entry === null ||
      typeof entry.id !== "string" ||
      typeof entry.model !== "string" ||
      typeof entry.baseUrl !== "string"
    ) {
      continue;
    }
    const id = entry.id.trim();
    const model = entry.model.trim();
    const baseUrl = entry.baseUrl.trim();
    if (id.length === 0 || model.length === 0 || baseUrl.length === 0) continue;
    if (seen.has(id)) continue;
    seen.add(id);
    const name = typeof entry.name === "string" ? entry.name.trim() : "";
    models.push({ id, model, baseUrl, name: name.length > 0 ? name : model });
  }
  if (models.length === 0) return EMPTY_CONFIG;
  const requested =
    typeof source.defaultModelId === "string" ? source.defaultModelId : "";
  return {
    defaultModelId: models.some((item) => item.id === requested)
      ? requested
      : models[0]!.id,
    models,
  };
}

async function readDesktopAiConfig(): Promise<DesktopAiConfig> {
  if (typeof window === "undefined") return EMPTY_CONFIG;
  const raw = await readRawConfig();
  return raw === null ? EMPTY_CONFIG : parseConfig(raw);
}

export async function writeDesktopAiConfig(
  config: DesktopAiConfig,
): Promise<void> {
  const serialized = JSON.stringify(config);
  try {
    await window.logixzen?.storage?.set(STORAGE_KEY, serialized);
  } catch {}
  try {
    window.localStorage.setItem(STORAGE_KEY, serialized);
  } catch {}
  await syncModelToAddon(config, config.defaultModelId, true);
  for (const listener of listeners) listener();
}

export async function getModelApiKey(modelId: string): Promise<string | null> {
  try {
    const value = await window.logixzen?.secrets?.retrieve(secretKeyName(modelId));
    if (typeof value === "string" && value.trim().length > 0) return value.trim();
  } catch {}
  return null;
}

export async function setModelApiKey(
  modelId: string,
  apiKey: string,
): Promise<void> {
  const trimmed = apiKey.trim();
  if (trimmed.length === 0) throw new Error("API key cannot be empty.");
  await window.logixzen?.secrets?.store(secretKeyName(modelId), trimmed);
}

export async function clearModelApiKey(modelId: string): Promise<void> {
  await window.logixzen?.secrets?.delete(secretKeyName(modelId));
  try {
    await window.logixzen?.addons?.invoke(ASSISTANT_ADDON_ID, "key.clear", {
      modelId,
    });
  } catch {}
}

async function resolveModelViews(
  config: DesktopAiConfig,
): Promise<DesktopAiModelView[]> {
  return Promise.all(
    config.models.map(async (entry) => ({
      ...entry,
      hasKey: (await getModelApiKey(entry.id)) !== null,
      isDefault: entry.id === config.defaultModelId,
    })),
  );
}

export async function syncModelToAddon(
  config: DesktopAiConfig,
  modelId?: string,
  pushKeys = false,
): Promise<void> {
  const api = window.logixzen?.addons;
  if (!api) return;
  try {
    const installed = (await api.list()).find(
      (item) =>
        item.id === ASSISTANT_ADDON_ID &&
        item.enabled &&
        item.state === "active",
    );
    if (!installed) return;

    const chosen =
      config.models.find((item) => item.id === modelId) ??
      config.models.find((item) => item.id === config.defaultModelId) ??
      config.models[0];

    if (pushKeys) {
      for (const entry of config.models) {
        const key = await getModelApiKey(entry.id);
        if (key !== null) {
          await api.invoke(ASSISTANT_ADDON_ID, "key.set", {
            apiKey: key,
            modelId: entry.id,
          });
        }
      }
    }

    await api.invoke(ASSISTANT_ADDON_ID, "config.set", {
      defaultModelId: chosen?.id ?? "",
      models: config.models,
    });
    window.dispatchEvent(new CustomEvent(AI_MODEL_CHANGED_EVENT));
  } catch {}
}

export function useDesktopAiModels(): {
  config: DesktopAiConfig;
  views: DesktopAiModelView[];
  loaded: boolean;
  reload: () => Promise<void>;
} {
  const [config, setConfig] = useState<DesktopAiConfig>(EMPTY_CONFIG);
  const [views, setViews] = useState<DesktopAiModelView[]>([]);
  const [loaded, setLoaded] = useState(false);

  const reload = useCallback(async (isMounted?: () => boolean): Promise<void> => {
    const nextConfig = await readDesktopAiConfig();
    const nextViews = await resolveModelViews(nextConfig);
    if (isMounted && !isMounted()) return;
    setConfig(nextConfig);
    setViews(nextViews);
    setLoaded(true);
  }, []);

  useEffect(() => {
    let active = true;
    const refresh = (): void => {
      void reload(() => active);
    };
    refresh();
    listeners.add(refresh);
    return () => {
      active = false;
      listeners.delete(refresh);
    };
  }, [reload]);

  return {
    config,
    views,
    loaded,
    reload: () => reload(),
  };
}
