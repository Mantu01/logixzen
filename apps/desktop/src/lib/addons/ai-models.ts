import { useEffect, useState } from "react";
import { ASSISTANT_ADDON_ID } from "@/shared/addons";

export type DesktopAiProvider = "openai" | "anthropic" | "openrouter" | "custom";

export interface DesktopAiModel {
  id: string;
  name: string;
  provider: DesktopAiProvider;
  model: string;
  baseUrl: string | null;
}

export interface DesktopAiPrivacy {
  sendSchemaOnly: boolean;
  sendHistory: boolean;
  sendProgress: boolean;
}

export interface DesktopAiConfig {
  defaultModelId: string;
  models: DesktopAiModel[];
  privacySettings: DesktopAiPrivacy;
}

export interface DesktopAiModelView extends DesktopAiModel {
  hasKey: boolean;
  isDefault: boolean;
}

const STORAGE_KEY = "logixzen.aiModelsConfig";
const SECRET_PREFIX = "logixzen:ai:key:";

export const AI_MODEL_CHANGED_EVENT = "logixzen:ai-model-changed";

export const PROVIDER_DEFAULT_MODELS: Record<DesktopAiProvider, string> = {
  openai: "gpt-4o-mini",
  anthropic: "claude-3-5-sonnet-latest",
  openrouter: "openai/gpt-4o-mini",
  custom: "llama3.2",
};

const EMPTY_CONFIG: DesktopAiConfig = {
  defaultModelId: "",
  models: [],
  privacySettings: {
    sendSchemaOnly: true,
    sendHistory: true,
    sendProgress: true,
  },
};

const listeners = new Set<() => void>();

function notifyListeners(): void {
  for (const listener of listeners) listener();
}

export function secretKeyName(modelId: string): string {
  return `${SECRET_PREFIX}${modelId}`;
}

export function isLocalBaseUrl(baseUrl: string | null | undefined): boolean {
  if (!baseUrl) return false;
  return /^http:\/\/(localhost|127\.0\.0\.1|\[::1\])/i.test(baseUrl.trim());
}

export async function readDesktopAiConfig(): Promise<DesktopAiConfig> {
  if (typeof window === "undefined") return EMPTY_CONFIG;
  let raw: string | null = null;
  try {
    raw =
      (await window.logixzen?.storage?.get(STORAGE_KEY)) ??
      window.localStorage.getItem(STORAGE_KEY);
  } catch {
    raw = null;
  }

  if (raw) {
    try {
      const parsed = JSON.parse(raw) as Partial<DesktopAiConfig>;
      const models = Array.isArray(parsed.models)
        ? parsed.models.filter(
            (m): m is DesktopAiModel =>
              Boolean(m) && typeof m.id === "string" && typeof m.model === "string",
          )
        : [];
      const privacyRaw: Partial<DesktopAiPrivacy> = parsed.privacySettings ?? {};
      const defaultId =
        typeof parsed.defaultModelId === "string" &&
        models.some((m) => m.id === parsed.defaultModelId)
          ? parsed.defaultModelId
          : (models[0]?.id ?? "");
      return {
        defaultModelId: defaultId,
        models,
        privacySettings: {
          sendSchemaOnly: privacyRaw.sendSchemaOnly !== false,
          sendHistory: privacyRaw.sendHistory !== false,
          sendProgress: privacyRaw.sendProgress !== false,
        },
      };
    } catch {}
  }

  const addonApi = window.logixzen?.addons;
  if (addonApi) {
    try {
      const list = await addonApi.list();
      const installed = list.find(
        (item) => item.id === ASSISTANT_ADDON_ID && item.enabled && item.state === "active",
      );
      if (installed) {
        const addonCfg = (await addonApi.invoke(
          ASSISTANT_ADDON_ID,
          "config.get",
        )) as {
          provider?: DesktopAiProvider;
          model?: string;
          baseUrl?: string | null;
          defaultModelId?: string;
          models?: DesktopAiModel[];
          privacySettings?: DesktopAiPrivacy;
        };
        const migratedModels: DesktopAiModel[] =
          Array.isArray(addonCfg.models) && addonCfg.models.length > 0
            ? addonCfg.models
            : addonCfg.model
              ? [
                  {
                    id: "default",
                    name: addonCfg.model,
                    provider: addonCfg.provider ?? "openai",
                    model: addonCfg.model,
                    baseUrl: addonCfg.baseUrl ?? null,
                  },
                ]
              : [];
        const migrated: DesktopAiConfig = {
          defaultModelId:
            addonCfg.defaultModelId &&
            migratedModels.some((m) => m.id === addonCfg.defaultModelId)
              ? addonCfg.defaultModelId
              : (migratedModels[0]?.id ?? ""),
          models: migratedModels,
          privacySettings: addonCfg.privacySettings ?? EMPTY_CONFIG.privacySettings,
        };
        if (migrated.models.length > 0) {
          await writeDesktopAiConfig(migrated, false);
        }
        return migrated;
      }
    } catch {}
  }

  return EMPTY_CONFIG;
}

export async function writeDesktopAiConfig(
  config: DesktopAiConfig,
  syncAddon = true,
): Promise<void> {
  const serialized = JSON.stringify(config);
  try {
    await window.logixzen?.storage?.set(STORAGE_KEY, serialized);
  } catch {}
  try {
    window.localStorage.setItem(STORAGE_KEY, serialized);
  } catch {}
  if (syncAddon) {
    await syncModelToAddon(config, config.defaultModelId);
  }
  notifyListeners();
}

export async function getModelApiKey(modelId: string): Promise<string | null> {
  try {
    const val = await window.logixzen?.secrets?.retrieve(secretKeyName(modelId));
    if (typeof val === "string" && val.trim().length > 0) return val.trim();
  } catch {}
  return null;
}

export async function setModelApiKey(
  modelId: string,
  apiKey: string,
): Promise<void> {
  const trimmed = apiKey.trim();
  if (!trimmed) throw new Error("API key cannot be empty.");
  await window.logixzen?.secrets?.store(secretKeyName(modelId), trimmed);
  notifyListeners();
}

export async function clearModelApiKey(modelId: string): Promise<void> {
  await window.logixzen?.secrets?.delete(secretKeyName(modelId));
  try {
    await window.logixzen?.addons?.invoke(ASSISTANT_ADDON_ID, "key.clear", {
      modelId,
    });
  } catch {}
  notifyListeners();
}

export async function resolveModelViews(
  config: DesktopAiConfig,
): Promise<DesktopAiModelView[]> {
  let addonHasDefaultKey = false;
  let addonDefaultKeySet = new Map<string, boolean>();
  const addonApi = window.logixzen?.addons;
  if (addonApi) {
    try {
      const addonCfg = (await addonApi.invoke(
        ASSISTANT_ADDON_ID,
        "config.get",
      )) as {
        hasKey?: boolean;
        modelViews?: Array<{ id: string; hasKey: boolean }>;
      };
      addonHasDefaultKey = Boolean(addonCfg.hasKey);
      if (Array.isArray(addonCfg.modelViews)) {
        addonDefaultKeySet = new Map(
          addonCfg.modelViews.map((v) => [v.id, Boolean(v.hasKey)]),
        );
      }
    } catch {}
  }

  return Promise.all(
    config.models.map(async (entry) => {
      const storedKey = await getModelApiKey(entry.id);
      const isDefault = entry.id === config.defaultModelId;
      const addonKnowsKey =
        addonDefaultKeySet.get(entry.id) ?? (isDefault && addonHasDefaultKey);
      return {
        ...entry,
        hasKey: storedKey !== null || addonKnowsKey,
        isDefault,
      };
    }),
  );
}

export async function syncModelToAddon(
  config: DesktopAiConfig,
  modelId?: string,
): Promise<void> {
  const addonApi = window.logixzen?.addons;
  if (!addonApi) return;
  try {
    const list = await addonApi.list();
    const active = list.find(
      (item) => item.id === ASSISTANT_ADDON_ID && item.enabled && item.state === "active",
    );
    if (!active) return;

    const chosen =
      (modelId ? config.models.find((m) => m.id === modelId) : undefined) ??
      config.models.find((m) => m.id === config.defaultModelId) ??
      config.models[0];

    if (chosen) {
      const key = await getModelApiKey(chosen.id);
      if (key) {
        await addonApi.invoke(ASSISTANT_ADDON_ID, "key.set", {
          apiKey: key,
          modelId: chosen.id,
        });
        await addonApi.invoke(ASSISTANT_ADDON_ID, "key.set", {
          apiKey: key,
        });
      }
      await addonApi.invoke(ASSISTANT_ADDON_ID, "config.set", {
        provider: chosen.provider,
        model: chosen.model,
        baseUrl: chosen.baseUrl,
        defaultModelId: chosen.id,
        models: config.models,
        privacySettings: config.privacySettings,
      });
    } else {
      await addonApi.invoke(ASSISTANT_ADDON_ID, "config.set", {
        defaultModelId: "",
        models: [],
        privacySettings: config.privacySettings,
      });
    }

    if (typeof window !== "undefined") {
      window.dispatchEvent(new CustomEvent(AI_MODEL_CHANGED_EVENT));
    }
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

  const load = async (): Promise<void> => {
    const nextCfg = await readDesktopAiConfig();
    const nextViews = await resolveModelViews(nextCfg);
    setConfig(nextCfg);
    setViews(nextViews);
    setLoaded(true);
  };

  useEffect(() => {
    let active = true;
    const refresh = (): void => {
      void readDesktopAiConfig().then(async (nextCfg) => {
        const nextViews = await resolveModelViews(nextCfg);
        if (!active) return;
        setConfig(nextCfg);
        setViews(nextViews);
        setLoaded(true);
      });
    };
    refresh();
    listeners.add(refresh);
    return () => {
      active = false;
      listeners.delete(refresh);
    };
  }, []);

  return { config, views, loaded, reload: load };
}
