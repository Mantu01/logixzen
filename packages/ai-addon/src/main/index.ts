import type {
  AddonMainHost,
  AiConfig,
  AiConfigView,
  AiModelProfile,
  AiModelProfileView,
  ChatTurnRequest,
} from "../shared/types";
import { clearApiKey, getApiKey, hasApiKey, setApiKey } from "./secrets";
import { resolveEndpoint, runChatTurn, testConnection } from "./providers";

const CONFIG_STORAGE_KEY = "config.json";
const EMPTY_CONFIG: AiConfig = { defaultModelId: "", models: [] };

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
  const profile: AiModelProfile = {
    id,
    model,
    baseUrl,
    name: name.length > 0 ? name : model,
  };
  resolveEndpoint(profile);
  return profile;
}

function sanitizeConfig(raw: unknown): AiConfig {
  const obj = asRecord(raw);
  const models: AiModelProfile[] = [];
  const seen = new Set<string>();
  for (const entry of Array.isArray(obj.models) ? obj.models : []) {
    const profile = sanitizeProfile(entry);
    if (profile !== null && !seen.has(profile.id)) {
      seen.add(profile.id);
      models.push(profile);
    }
  }
  if (models.length === 0) return EMPTY_CONFIG;
  const requested =
    typeof obj.defaultModelId === "string" ? obj.defaultModelId.trim() : "";
  const defaultModelId = models.some((item) => item.id === requested)
    ? requested
    : models[0]!.id;
  return { defaultModelId, models };
}

async function readConfig(host: AddonMainHost): Promise<AiConfig> {
  const raw = await host.storage.get(CONFIG_STORAGE_KEY);
  if (raw === null) return EMPTY_CONFIG;
  try {
    return sanitizeConfig(JSON.parse(raw));
  } catch {
    return EMPTY_CONFIG;
  }
}

async function buildConfigView(
  host: AddonMainHost,
  config: AiConfig,
): Promise<AiConfigView> {
  const modelViews: AiModelProfileView[] = await Promise.all(
    config.models.map(async (profile) => ({
      ...profile,
      hasKey: await hasApiKey(host, profile.id),
      isDefault: profile.id === config.defaultModelId,
    })),
  );
  return { ...config, modelViews };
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

export async function activate(host: AddonMainHost): Promise<void> {
  host.ipc.handle("config.get", async (): Promise<AiConfigView> => {
    return buildConfigView(host, await readConfig(host));
  });

  host.ipc.handle("config.set", async (payload): Promise<AiConfigView> => {
    const previous = await readConfig(host);
    const config = sanitizeConfig(payload);
    const nextIds = new Set(config.models.map((item) => item.id));
    for (const old of previous.models) {
      if (!nextIds.has(old.id)) await clearApiKey(host, old.id);
    }
    await host.storage.set(CONFIG_STORAGE_KEY, JSON.stringify(config));
    return buildConfigView(host, config);
  });

  host.ipc.handle("key.set", async (payload): Promise<{ hasKey: boolean }> => {
    const obj = asRecord(payload);
    const modelId = typeof obj.modelId === "string" ? obj.modelId.trim() : "";
    if (typeof obj.apiKey !== "string" || modelId.length === 0) {
      throw new Error("Model ID and API key are required.");
    }
    await setApiKey(host, obj.apiKey, modelId);
    return { hasKey: true };
  });

  host.ipc.handle("key.has", async (payload): Promise<{ hasKey: boolean }> => {
    const modelId = asRecord(payload).modelId;
    if (typeof modelId !== "string" || modelId.trim().length === 0) {
      return { hasKey: false };
    }
    return { hasKey: await hasApiKey(host, modelId.trim()) };
  });

  host.ipc.handle("key.clear", async (payload): Promise<{ hasKey: boolean }> => {
    const modelId = asRecord(payload).modelId;
    if (typeof modelId !== "string" || modelId.trim().length === 0) {
      throw new Error("Model ID is required.");
    }
    await clearApiKey(host, modelId.trim());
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
        return { ok: false, error: "Add a model in Settings first." };
      }
      const overrideKey =
        typeof obj.apiKey === "string" && obj.apiKey.trim().length > 0
          ? obj.apiKey.trim()
          : null;
      const key = overrideKey ?? (await getApiKey(host, profile.id));
      return testConnection(host, profile, key);
    },
  );

  host.ipc.handle("chat.turn", async (payload) => {
    const request = payload as ChatTurnRequest;
    if (request === null || typeof request !== "object") {
      throw new Error("Invalid chat request payload.");
    }
    const config = await readConfig(host);
    const profile = activeProfile(config, request.modelId);
    if (profile === null) throw new Error("Add a model in Settings first.");
    const key = await getApiKey(host, profile.id);
    return runChatTurn(host, profile, request, key);
  });
}

export function deactivate(): void {}
