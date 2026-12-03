import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  DEFAULT_SYSTEM_PROMPT,
  LEGACY_SYSTEM_PROMPT,
  PREVIOUS_DEFAULT_SYSTEM_PROMPT,
  isLocalEndpoint as isLocalBaseUrl,
} from "@logixzen/ai-addon/shared/types";
import { nativeStorage } from "@/lib/native-storage";
import { ASSISTANT_ADDON_ID } from "@/shared/addons";

export { DEFAULT_SYSTEM_PROMPT, isLocalBaseUrl };

export interface DesktopAiModel {
  id: string;
  name: string;
  model: string;
}

export interface DesktopAiProvider {
  id: string;
  name: string;
  baseUrl: string;
  models: DesktopAiModel[];
}

interface DesktopAiConfig {
  defaultModelId: string;
  providers: DesktopAiProvider[];
  systemPrompt: string;
}

export interface DesktopAiProviderView extends DesktopAiProvider {
  hasKey: boolean;
}

interface DesktopAiModelView {
  id: string;
  name: string;
  model: string;
  baseUrl: string;
  providerId: string;
  providerName: string;
  hasKey: boolean;
  isDefault: boolean;
}

const STORAGE_KEY = "logixzen.aiModels";
const SELECTED_MODEL_KEY = "logixzen.aiSelectedModelId";
const LEGACY_SECRET_PREFIX = "logixzen:ai:key:";
const PROVIDER_SECRET_PREFIX = "logixzen:ai:provider-key:";
const AI_MODEL_CHANGED_EVENT = "logixzen:ai-model-changed";

const EMPTY_CONFIG: DesktopAiConfig = {
  defaultModelId: "",
  providers: [],
  systemPrompt: DEFAULT_SYSTEM_PROMPT,
};

const listeners = new Set<() => void>();
const GENERIC_SUBDOMAINS = new Set(["www", "api", "apis", "llm", "ai", "inference", "gateway", "proxy", "router", "edge", "chat", "models", "cloud", "open", "v1", "v2"]);
const MULTI_TLDS = new Set(["co.uk", "org.uk", "co.jp", "com.au", "com.br", "co.in", "co.kr", "com.cn", "com.sg"]);

function providerSecretKeyName(providerId: string): string {
  return `${PROVIDER_SECRET_PREFIX}${providerId}`;
}

function formatHostToken(raw: string): string {
  return raw
    .split(/[-_]+/)
    .filter(Boolean)
    .map((part) => part.charAt(0).toUpperCase() + part.slice(1))
    .join(" ");
}

export function inferProviderName(baseUrl: string, fallback?: string): string {
  const explicit = fallback?.trim() ?? "";
  if (explicit.length > 0) return explicit;
  const trimmed = baseUrl.trim();
  if (!trimmed) return "AI Provider";
  try {
    const normalized = /^[a-zA-Z][a-zA-Z0-9+.-]*:\/\//.test(trimmed) ? trimmed : `https://${trimmed}`;
    const { hostname, port } = new URL(normalized);
    const host = hostname.toLowerCase().replace(/^\[|\]$/g, "");
    if (host === "localhost" || host === "127.0.0.1" || host === "::1" || host === "0.0.0.0") {
      return port ? `Local (${port})` : "Local";
    }
    if (/^(?:\d{1,3}\.){3}\d{1,3}$/.test(host) || host.includes(":")) {
      return port ? `${host}:${port}` : host;
    }
    const parts = host.split(".").filter(Boolean);
    if (parts.length <= 1) return formatHostToken(parts[0] ?? "") || host;
    const tldLen = MULTI_TLDS.has(`${parts.at(-2)}.${parts.at(-1)}`) && parts.length > 2 ? 2 : 1;
    let stem = parts.slice(0, parts.length - tldLen);
    while (stem.length > 1 && GENERIC_SUBDOMAINS.has(stem[0]!)) stem = stem.slice(1);
    if (stem.length > 1 && GENERIC_SUBDOMAINS.has(stem.at(-1)!)) stem = stem.slice(0, -1);
    const rootTld = parts.at(-1)!;
    const chosen = rootTld === "local" || rootTld === "internal" || rootTld === "lan" ? stem[0]! : stem.at(-1)!;
    const label = formatHostToken(chosen) || host;
    return port ? `${label} (${port})` : label;
  } catch {
    return "AI Provider";
  }
}

export function createAiId(prefix: "provider" | "model"): string {
  return `${prefix}-${crypto.randomUUID().slice(0, 8)}`;
}

function sanitizeModels(rawModels: unknown, seenModelIds: Set<string>): DesktopAiModel[] {
  const models: DesktopAiModel[] = [];
  for (const entry of Array.isArray(rawModels) ? rawModels : []) {
    if (!entry || typeof entry !== "object") continue;
    const item = entry as Partial<DesktopAiModel>;
    const id = typeof item.id === "string" ? item.id.trim() : "";
    const model = typeof item.model === "string" ? item.model.trim() : "";
    if (!id || !model || seenModelIds.has(id)) continue;
    seenModelIds.add(id);
    const name = typeof item.name === "string" ? item.name.trim() : "";
    models.push({ id, model, name: name || model });
  }
  return models;
}

function parseConfig(raw: string): DesktopAiConfig {
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    return EMPTY_CONFIG;
  }
  if (!parsed || typeof parsed !== "object") return EMPTY_CONFIG;
  const source = parsed as Record<string, unknown>;
  const rawPrompt =
    typeof source.systemPrompt === "string" ? source.systemPrompt.trim() : "";
  const systemPrompt =
    rawPrompt.length > 0 &&
    rawPrompt !== LEGACY_SYSTEM_PROMPT &&
    rawPrompt !== PREVIOUS_DEFAULT_SYSTEM_PROMPT
      ? rawPrompt
      : DEFAULT_SYSTEM_PROMPT;

  const seenProviderIds = new Set<string>();
  const seenModelIds = new Set<string>();
  const providers: DesktopAiProvider[] = [];

  if (Array.isArray(source.providers)) {
    for (const entry of source.providers) {
      if (!entry || typeof entry !== "object") continue;
      const rawProv = entry as Partial<DesktopAiProvider>;
      const id = typeof rawProv.id === "string" ? rawProv.id.trim() : "";
      const baseUrl = typeof rawProv.baseUrl === "string" ? rawProv.baseUrl.trim() : "";
      if (!id || !baseUrl || seenProviderIds.has(id)) continue;
      seenProviderIds.add(id);
      const rawName = typeof rawProv.name === "string" ? rawProv.name.trim() : "";
      providers.push({
        id,
        name: rawName || inferProviderName(baseUrl),
        baseUrl,
        models: sanitizeModels(rawProv.models, seenModelIds),
      });
    }
  } else if (Array.isArray(source.models)) {
    const byUrl = new Map<string, DesktopAiProvider>();
    for (const entry of source.models) {
      if (!entry || typeof entry !== "object") continue;
      const item = entry as { id?: unknown; name?: unknown; model?: unknown; baseUrl?: unknown };
      const id = typeof item.id === "string" ? item.id.trim() : "";
      const model = typeof item.model === "string" ? item.model.trim() : "";
      const baseUrl = typeof item.baseUrl === "string" ? item.baseUrl.trim() : "";
      if (!id || !model || !baseUrl || seenModelIds.has(id)) continue;
      seenModelIds.add(id);
      const displayName = typeof item.name === "string" ? item.name.trim() : "";
      let group = byUrl.get(baseUrl);
      if (!group) {
        group = {
          id: `provider-${providers.length + 1}`,
          name: inferProviderName(baseUrl, displayName),
          baseUrl,
          models: [],
        };
        byUrl.set(baseUrl, group);
        providers.push(group);
      }
      group.models.push({ id, model, name: displayName || model });
    }
  }

  const allModels = providers.flatMap((provider) => provider.models);
  const requested = typeof source.defaultModelId === "string" ? source.defaultModelId.trim() : "";
  const defaultModelId = allModels.some((item) => item.id === requested)
    ? requested
    : (allModels[0]?.id ?? "");

  return { defaultModelId, providers, systemPrompt };
}

async function readDesktopAiConfig(): Promise<DesktopAiConfig> {
  if (typeof window === "undefined") return EMPTY_CONFIG;
  const raw = await nativeStorage.getItem(STORAGE_KEY);
  return raw === null || typeof raw !== "string" ? EMPTY_CONFIG : parseConfig(raw);
}

export async function writeDesktopAiConfig(config: DesktopAiConfig): Promise<void> {
  if (typeof window === "undefined") return;
  await nativeStorage.setItem(STORAGE_KEY, JSON.stringify(config));
  await syncDesktopAiToAddon(config, true);
  for (const listener of listeners) listener();
}

export async function getProviderApiKey(
  providerId: string,
  legacyModelIds: string[] = [],
): Promise<string | null> {
  const secrets = window.logixzen?.secrets;
  if (!secrets) return null;
  try {
    const direct = await secrets.retrieve(providerSecretKeyName(providerId));
    if (typeof direct === "string" && direct.trim().length > 0) return direct.trim();
    for (const modelId of legacyModelIds) {
      const legacy = await secrets.retrieve(`${LEGACY_SECRET_PREFIX}${modelId}`);
      if (typeof legacy === "string" && legacy.trim().length > 0) {
        const trimmed = legacy.trim();
        await secrets.store(providerSecretKeyName(providerId), trimmed);
        return trimmed;
      }
    }
  } catch {}
  return null;
}

export async function setProviderApiKey(providerId: string, apiKey: string): Promise<void> {
  const trimmed = apiKey.trim();
  if (!trimmed) throw new Error("API key cannot be empty.");
  await window.logixzen?.secrets?.store(providerSecretKeyName(providerId), trimmed);
  try {
    await window.logixzen?.addons?.invoke(ASSISTANT_ADDON_ID, "key.set", {
      providerId,
      apiKey: trimmed,
    });
    window.dispatchEvent(new CustomEvent(AI_MODEL_CHANGED_EVENT));
  } catch {}
}

export async function clearProviderApiKey(
  providerId: string,
  modelIds: string[] = [],
): Promise<void> {
  await window.logixzen?.secrets?.delete(providerSecretKeyName(providerId));
  for (const modelId of modelIds) {
    try {
      await window.logixzen?.secrets?.delete(`${LEGACY_SECRET_PREFIX}${modelId}`);
    } catch {}
  }
  try {
    await window.logixzen?.addons?.invoke(ASSISTANT_ADDON_ID, "key.clear", { providerId });
    for (const modelId of modelIds) {
      await window.logixzen?.addons?.invoke(ASSISTANT_ADDON_ID, "key.clear", { modelId });
    }
    window.dispatchEvent(new CustomEvent(AI_MODEL_CHANGED_EVENT));
  } catch {}
}

function mapProviderModels<T extends DesktopAiProvider>(
  providers: T[],
  build: (provider: T, model: DesktopAiModel) => DesktopAiModelView,
): DesktopAiModelView[] {
  return providers.flatMap((provider) =>
    provider.models.map((item) => build(provider, item)),
  );
}

export async function syncDesktopAiToAddon(
  config: DesktopAiConfig,
  pushKeys = true,
): Promise<void> {
  const api = window.logixzen?.addons;
  if (!api) return;
  try {
    const installed = (await api.list()).find(
      (item) => item.id === ASSISTANT_ADDON_ID && item.enabled && item.state === "active",
    );
    if (!installed) return;

    if (pushKeys) {
      for (const provider of config.providers) {
        const key = await getProviderApiKey(
          provider.id,
          provider.models.map((item) => item.id),
        );
        if (key !== null) {
          await api.invoke(ASSISTANT_ADDON_ID, "key.set", { apiKey: key, providerId: provider.id });
        }
      }
    }

    const models = config.providers.flatMap((provider) =>
      provider.models.map((item) => ({
        id: item.id,
        name: item.name,
        model: item.model,
        baseUrl: provider.baseUrl,
        providerId: provider.id,
        providerName: provider.name,
      })),
    );
    await api.invoke(ASSISTANT_ADDON_ID, "config.set", {
      defaultModelId: config.defaultModelId,
      models,
      systemPrompt: config.systemPrompt || DEFAULT_SYSTEM_PROMPT,
    });
    window.dispatchEvent(new CustomEvent(AI_MODEL_CHANGED_EVENT));
  } catch {}
}

export function readSelectedChatModelId(): string {
  if (typeof window === "undefined") return "";
  try {
    return window.localStorage.getItem(SELECTED_MODEL_KEY) ?? "";
  } catch {
    return "";
  }
}

export function writeSelectedChatModelId(modelId: string): void {
  if (typeof window === "undefined") return;
  try {
    if (modelId.trim().length > 0) window.localStorage.setItem(SELECTED_MODEL_KEY, modelId);
    else window.localStorage.removeItem(SELECTED_MODEL_KEY);
  } catch {}
}

export function useDesktopAiModels(): {
  config: DesktopAiConfig;
  providers: DesktopAiProviderView[];
  views: DesktopAiModelView[];
  loaded: boolean;
  reload: () => Promise<DesktopAiConfig>;
} {
  const [config, setConfig] = useState<DesktopAiConfig>(EMPTY_CONFIG);
  const [providers, setProviders] = useState<DesktopAiProviderView[]>([]);
  const [loaded, setLoaded] = useState(false);
  const seqRef = useRef(0);
  const mountedRef = useRef(true);

  const reload = useCallback(async (): Promise<DesktopAiConfig> => {
    const seq = ++seqRef.current;
    const nextConfig = await readDesktopAiConfig();
    const nextProviders = await Promise.all(
      nextConfig.providers.map(async (provider) => ({
        ...provider,
        hasKey: (await getProviderApiKey(provider.id, provider.models.map((m) => m.id))) !== null,
      })),
    );
    if (!mountedRef.current || seq !== seqRef.current) return nextConfig;
    setConfig(nextConfig);
    setProviders(nextProviders);
    setLoaded(true);
    return nextConfig;
  }, []);

  useEffect(() => {
    mountedRef.current = true;
    const refresh = (): void => {
      void reload();
    };
    refresh();
    listeners.add(refresh);
    return () => {
      mountedRef.current = false;
      listeners.delete(refresh);
    };
  }, [reload]);

  const views = useMemo(
    () =>
      mapProviderModels(providers, (provider, item) => ({
        id: item.id,
        name: item.name,
        model: item.model,
        baseUrl: provider.baseUrl,
        providerId: provider.id,
        providerName: provider.name,
        hasKey: provider.hasKey,
        isDefault: item.id === config.defaultModelId,
      })),
    [providers, config.defaultModelId],
  );

  return { config, providers, views, loaded, reload };
}
