import {
  DEFAULT_SYSTEM_PROMPT,
  LEGACY_SYSTEM_PROMPT,
  PREVIOUS_DEFAULT_SYSTEM_PROMPT,
  PREVIOUS_ROLE_SYSTEM_PROMPT,
  type AddonMainHost,
  type AiConfig,
  type AiConfigView,
  type AiModelProfile,
  type AiModelProfileView,
  type ChatTurnRequest,
} from "../shared/types";
import { clearApiKey, getApiKey, setApiKey, type SecretKind } from "./secrets";
import { resolveEndpoint, runChatTurn, testConnection } from "./providers";

const CONFIG_STORAGE_KEY = "config.json";
const THREADS_STORAGE_KEY = "threads.v1";
const EMPTY_CONFIG: AiConfig = {
  defaultModelId: "",
  models: [],
  systemPrompt: DEFAULT_SYSTEM_PROMPT,
};

function asRecord(payload: unknown): Record<string, unknown> {
  return payload !== null && typeof payload === "object"
    ? (payload as Record<string, unknown>)
    : {};
}

function sanitizeProfile(raw: unknown): AiModelProfile | null {
  if (raw === null || typeof raw !== "object" || Array.isArray(raw)) return null;
  const obj = raw as Record<string, unknown>;
  const id = typeof obj.id === "string" ? obj.id.trim() : "";
  const model = typeof obj.model === "string" ? obj.model.trim() : "";
  const baseUrl = typeof obj.baseUrl === "string" ? obj.baseUrl.trim() : "";
  if (id.length === 0 || model.length === 0 || baseUrl.length === 0) return null;
  const name = typeof obj.name === "string" ? obj.name.trim() : "";
  const providerId =
    typeof obj.providerId === "string" && obj.providerId.trim().length > 0
      ? obj.providerId.trim()
      : undefined;
  const providerName =
    typeof obj.providerName === "string" && obj.providerName.trim().length > 0
      ? obj.providerName.trim()
      : undefined;
  const profile: AiModelProfile = {
    id,
    model,
    baseUrl,
    name: name.length > 0 ? name : model,
    ...(providerId ? { providerId } : {}),
    ...(providerName ? { providerName } : {}),
  };
  resolveEndpoint(profile);
  return profile;
}

function sanitizeConfig(raw: unknown): AiConfig {
  const obj = asRecord(raw);
  const rawPrompt =
    typeof obj.systemPrompt === "string" ? obj.systemPrompt.trim() : "";
  const systemPrompt =
    rawPrompt.length > 0 &&
    rawPrompt !== LEGACY_SYSTEM_PROMPT &&
    rawPrompt !== PREVIOUS_DEFAULT_SYSTEM_PROMPT &&
    rawPrompt !== PREVIOUS_ROLE_SYSTEM_PROMPT
      ? rawPrompt
      : DEFAULT_SYSTEM_PROMPT;
  const models: AiModelProfile[] = [];
  const seen = new Set<string>();
  for (const entry of Array.isArray(obj.models) ? obj.models : []) {
    const profile = sanitizeProfile(entry);
    if (profile !== null && !seen.has(profile.id)) {
      seen.add(profile.id);
      models.push(profile);
    }
  }
  if (models.length === 0) return { ...EMPTY_CONFIG, systemPrompt };
  const requested =
    typeof obj.defaultModelId === "string" ? obj.defaultModelId.trim() : "";
  const defaultModelId = models.some((item) => item.id === requested)
    ? requested
    : models[0]!.id;
  return { defaultModelId, models, systemPrompt };
}

async function resolveProfileKey(
  host: AddonMainHost,
  profile: AiModelProfile,
): Promise<string | null> {
  if (profile.providerId) {
    const providerKey = await getApiKey(host, profile.providerId, "provider");
    if (providerKey !== null) return providerKey;
  }
  return getApiKey(host, profile.id, "model");
}

function resolveKeyTarget(obj: Record<string, unknown>): {
  id: string;
  kind: SecretKind;
} | null {
  const providerId =
    typeof obj.providerId === "string" ? obj.providerId.trim() : "";
  if (providerId.length > 0) return { id: providerId, kind: "provider" };
  const modelId = typeof obj.modelId === "string" ? obj.modelId.trim() : "";
  if (modelId.length > 0) return { id: modelId, kind: "model" };
  return null;
}

async function readConfig(host: AddonMainHost): Promise<AiConfig> {
  const raw = await host.storage.get(CONFIG_STORAGE_KEY);
  if (raw === null) return { ...EMPTY_CONFIG };
  try {
    return sanitizeConfig(JSON.parse(raw));
  } catch {
    return { ...EMPTY_CONFIG };
  }
}

async function buildConfigView(
  host: AddonMainHost,
  config: AiConfig,
): Promise<AiConfigView> {
  const modelViews: AiModelProfileView[] = await Promise.all(
    config.models.map(async (profile) => ({
      ...profile,
      hasKey: (await resolveProfileKey(host, profile)) !== null,
      isDefault: profile.id === config.defaultModelId,
    })),
  );
  return {
    defaultModelId: config.defaultModelId,
    models: config.models,
    systemPrompt: config.systemPrompt ?? DEFAULT_SYSTEM_PROMPT,
    modelViews,
  };
}

function activeProfile(
  config: AiConfig,
  requestedId: unknown,
): AiModelProfile | null {
  if (config.models.length === 0) return null;
  const id = typeof requestedId === "string" ? requestedId.trim() : "";
  return (
    config.models.find((item) => item.id === id) ??
    config.models.find((item) => item.id === config.defaultModelId) ??
    config.models[0] ??
    null
  );
}

const activeStreams = new Map<string, AbortController>();
const preAbortedStreams = new Set<string>();

export async function activate(host: AddonMainHost): Promise<void> {
  host.ipc.handle("config.get", async (): Promise<AiConfigView> => {
    return buildConfigView(host, await readConfig(host));
  });

  host.ipc.handle("config.set", async (payload): Promise<AiConfigView> => {
    const previous = await readConfig(host);
    const config = sanitizeConfig(payload);
    const nextIds = new Set(config.models.map((item) => item.id));
    for (const old of previous.models) {
      if (!nextIds.has(old.id)) await clearApiKey(host, old.id, "model");
    }
    await host.storage.set(CONFIG_STORAGE_KEY, JSON.stringify(config));
    return buildConfigView(host, config);
  });

  host.ipc.handle("key.set", async (payload): Promise<{ hasKey: boolean }> => {
    const obj = asRecord(payload);
    const target = resolveKeyTarget(obj);
    if (typeof obj.apiKey !== "string" || target === null) {
      throw new Error("Provider or model ID and API key are required.");
    }
    await setApiKey(host, obj.apiKey, target.id, target.kind);
    return { hasKey: true };
  });

  host.ipc.handle("key.has", async (payload): Promise<{ hasKey: boolean }> => {
    const target = resolveKeyTarget(asRecord(payload));
    if (target === null) return { hasKey: false };
    return {
      hasKey: (await getApiKey(host, target.id, target.kind)) !== null,
    };
  });

  host.ipc.handle("key.clear", async (payload): Promise<{ hasKey: boolean }> => {
    const target = resolveKeyTarget(asRecord(payload));
    if (target === null) {
      throw new Error("Provider or model ID is required.");
    }
    await clearApiKey(host, target.id, target.kind);
    return { hasKey: false };
  });

  host.ipc.handle(
    "connection.test",
    async (payload): Promise<{ ok: boolean; error?: string }> => {
      const obj = asRecord(payload);
      const config = await readConfig(host);
      const override = sanitizeProfile(obj.config);
      const profile = override ?? activeProfile(config, obj.modelId);
      if (profile === null) {
        return {
          ok: false,
          error: "Add an AI provider and model in Settings first.",
        };
      }
      const overrideKey =
        typeof obj.apiKey === "string" && obj.apiKey.trim().length > 0
          ? obj.apiKey.trim()
          : null;
      const key = overrideKey ?? (await resolveProfileKey(host, profile));
      return testConnection(host, profile, key);
    },
  );

  host.ipc.handle("chat.abort", async (payload): Promise<{ aborted: boolean }> => {
    const streamId = asRecord(payload).streamId;
    if (typeof streamId === "string" && streamId.length > 0) {
      preAbortedStreams.add(streamId);
      activeStreams.get(streamId)?.abort();
      return { aborted: true };
    }
    return { aborted: false };
  });

  host.ipc.handle("chat.turn", async (payload) => {
    const request = payload as ChatTurnRequest;
    if (request === null || typeof request !== "object") {
      throw new Error("Invalid chat request payload.");
    }
    const streamId =
      typeof request.streamId === "string" && request.streamId.length > 0
        ? request.streamId
        : "";
    if (streamId && preAbortedStreams.has(streamId)) {
      preAbortedStreams.delete(streamId);
      return { type: "aborted", text: "", calls: [] };
    }
    const controller = streamId ? new AbortController() : null;
    if (streamId && controller) {
      activeStreams.set(streamId, controller);
    }
    try {
      const config = await readConfig(host);
      const profile = activeProfile(config, request.modelId);
      if (profile === null) {
        throw new Error("Add an AI provider and model in Settings first.");
      }
      const key = await resolveProfileKey(host, profile);
      if (controller?.signal.aborted) {
        return { type: "aborted", text: "", calls: [] };
      }
      return await runChatTurn(host, profile, request, key, config.systemPrompt, {
        ...(controller ? { signal: controller.signal } : {}),
        onStream: (event) => {
          host.ipc.emit?.("chat.stream", event);
        },
      });
    } finally {
      if (streamId) {
        activeStreams.delete(streamId);
        preAbortedStreams.delete(streamId);
      }
    }
  });

  host.ipc.handle("threads.get", async (): Promise<unknown> => {
    const raw = await host.storage.get(THREADS_STORAGE_KEY);
    if (raw === null) return null;
    try {
      return JSON.parse(raw) as unknown;
    } catch {
      return null;
    }
  });

  host.ipc.handle("threads.set", async (payload): Promise<{ ok: boolean }> => {
    await host.storage.set(THREADS_STORAGE_KEY, JSON.stringify(payload ?? {}));
    return { ok: true };
  });
}

export function deactivate(): void {
  for (const controller of activeStreams.values()) {
    controller.abort();
  }
  activeStreams.clear();
  preAbortedStreams.clear();
}
