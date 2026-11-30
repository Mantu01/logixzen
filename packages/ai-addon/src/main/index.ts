import type {
  AddonMainHost,
  AiConfig,
  AiConfigView,
  AiModelProfile,
  AiModelProfileView,
  AiProvider,
  ChatTurnRequest,
} from "../shared/types";
import { clearApiKey, hasApiKey, setApiKey } from "./secrets";
import {
  defaultModelForProvider,
  executeChatStep,
  resolveEndpointUrl,
  runConnectionTest,
} from "./providers";

const CONFIG_STORAGE_KEY = "config.json";
const VALID_PROVIDERS: ReadonlySet<string> = new Set<AiProvider>([
  "openai",
  "anthropic",
  "openrouter",
  "custom",
]);

function defaultProfile(): AiModelProfile {
  const model = defaultModelForProvider("openai");
  return {
    id: "default",
    name: model,
    provider: "openai",
    model,
    baseUrl: null,
  };
}

function defaultConfig(): AiConfig {
  const first = defaultProfile();
  return {
    provider: first.provider,
    model: first.model,
    baseUrl: first.baseUrl,
    defaultModelId: first.id,
    models: [first],
    privacySettings: {
      sendSchemaOnly: true,
      sendHistory: true,
      sendProgress: true,
    },
  };
}

function sanitizeProfile(
  raw: unknown,
  fallbackId: string,
): AiModelProfile | null {
  if (raw === null || typeof raw !== "object" || Array.isArray(raw)) {
    return null;
  }
  const obj = raw as Record<string, unknown>;
  const provider =
    typeof obj.provider === "string" && VALID_PROVIDERS.has(obj.provider)
      ? (obj.provider as AiProvider)
      : "openai";
  const model =
    typeof obj.model === "string"
      ? obj.model.trim()
      : defaultModelForProvider(provider);
  const baseUrl =
    typeof obj.baseUrl === "string" && obj.baseUrl.trim().length > 0
      ? obj.baseUrl.trim()
      : null;
  const rawId = typeof obj.id === "string" ? obj.id.trim() : "";
  const id = rawId.length > 0 ? rawId : fallbackId;
  const rawName = typeof obj.name === "string" ? obj.name.trim() : "";
  const name = rawName.length > 0 ? rawName : model || provider.toUpperCase();

  return { id, name, provider, model, baseUrl };
}

function sanitizeConfig(raw: unknown, previous?: AiConfig): AiConfig {
  const base = previous ?? defaultConfig();
  if (raw === null || typeof raw !== "object" || Array.isArray(raw)) {
    return base;
  }
  const obj = raw as Record<string, unknown>;

  const privacyRaw =
    obj.privacySettings !== null &&
    typeof obj.privacySettings === "object" &&
    !Array.isArray(obj.privacySettings)
      ? (obj.privacySettings as Record<string, unknown>)
      : base.privacySettings;
  const privacyRecord = privacyRaw as Record<string, unknown>;
  const privacySettings = {
    sendSchemaOnly: privacyRecord.sendSchemaOnly !== false,
    sendHistory: privacyRecord.sendHistory !== false,
    sendProgress: privacyRecord.sendProgress !== false,
  };

  let models: AiModelProfile[] = [];
  if (Array.isArray(obj.models)) {
    const seen = new Set<string>();
    for (let i = 0; i < obj.models.length; i += 1) {
      const parsed = sanitizeProfile(obj.models[i], `model-${i + 1}`);
      if (parsed && !seen.has(parsed.id)) {
        seen.add(parsed.id);
        models.push(parsed);
      }
    }
  } else {
    const provider =
      typeof obj.provider === "string" && VALID_PROVIDERS.has(obj.provider)
        ? (obj.provider as AiProvider)
        : base.provider;
    const model =
      typeof obj.model === "string"
        ? obj.model.trim()
        : defaultModelForProvider(provider);
    const baseUrl =
      typeof obj.baseUrl === "string" && obj.baseUrl.trim().length > 0
        ? obj.baseUrl.trim()
        : null;

    const existingDefault = base.models.find(
      (item) => item.id === base.defaultModelId,
    );
    const targetId = existingDefault?.id ?? base.models[0]?.id ?? "default";
    const updated: AiModelProfile = {
      id: targetId,
      name:
        existingDefault && existingDefault.model === model
          ? existingDefault.name
          : model || provider.toUpperCase(),
      provider,
      model,
      baseUrl,
    };
    if (base.models.length > 0) {
      const idx = base.models.findIndex((item) => item.id === targetId);
      models = base.models.slice();
      if (idx >= 0) models[idx] = updated;
      else models.unshift(updated);
    } else {
      models = [updated];
    }
  }

  let defaultModelId =
    typeof obj.defaultModelId === "string" && obj.defaultModelId.trim().length > 0
      ? obj.defaultModelId.trim()
      : base.defaultModelId;

  if (models.length === 0) {
    defaultModelId = "";
    return {
      provider: "openai",
      model: "",
      baseUrl: null,
      defaultModelId: "",
      models: [],
      privacySettings,
    };
  }

  const primary =
    models.find((item) => item.id === defaultModelId) ?? models[0]!;
  defaultModelId = primary.id;

  return {
    provider: primary.provider,
    model: primary.model,
    baseUrl: primary.baseUrl,
    defaultModelId,
    models,
    privacySettings,
  };
}

async function readConfig(host: AddonMainHost): Promise<AiConfig> {
  const raw = await host.storage.get(CONFIG_STORAGE_KEY);
  if (raw === null) return defaultConfig();
  try {
    return sanitizeConfig(JSON.parse(raw));
  } catch {
    return defaultConfig();
  }
}

async function buildConfigView(
  host: AddonMainHost,
  config: AiConfig,
): Promise<AiConfigView> {
  const modelViews: AiModelProfileView[] = await Promise.all(
    config.models.map(async (profile) => {
      const isDefault = profile.id === config.defaultModelId;
      return {
        ...profile,
        hasKey: await hasApiKey(host, profile.id, isDefault),
        isDefault,
      };
    }),
  );
  const defaultView =
    modelViews.find((item) => item.isDefault) ?? modelViews[0];
  const hasKey = defaultView
    ? defaultView.hasKey
    : await hasApiKey(host, undefined, true);
  return {
    ...config,
    hasKey,
    modelViews,
  };
}

export async function activate(host: AddonMainHost): Promise<void> {
  host.ipc.handle("config.get", async (): Promise<AiConfigView> => {
    const config = await readConfig(host);
    return buildConfigView(host, config);
  });

  host.ipc.handle("config.set", async (payload): Promise<AiConfigView> => {
    const previous = await readConfig(host);
    const config = sanitizeConfig(payload, previous);
    for (const profile of config.models) {
      if (profile.baseUrl !== null || profile.provider === "custom") {
        resolveEndpointUrl(profile.provider, profile.baseUrl);
      }
    }
    const nextIds = new Set(config.models.map((item) => item.id));
    for (const old of previous.models) {
      if (!nextIds.has(old.id)) {
        await clearApiKey(host, old.id);
      }
    }
    await host.storage.set(CONFIG_STORAGE_KEY, JSON.stringify(config));
    return buildConfigView(host, config);
  });

  host.ipc.handle("key.set", async (payload): Promise<{ hasKey: boolean }> => {
    const obj =
      payload !== null && typeof payload === "object"
        ? (payload as Record<string, unknown>)
        : {};
    if (typeof obj.apiKey !== "string") {
      throw new Error("Missing apiKey string.");
    }
    const modelId =
      typeof obj.modelId === "string" && obj.modelId.trim().length > 0
        ? obj.modelId.trim()
        : undefined;
    await setApiKey(host, obj.apiKey, modelId);
    return { hasKey: true };
  });

  host.ipc.handle("key.has", async (payload): Promise<{ hasKey: boolean }> => {
    const obj =
      payload !== null && typeof payload === "object"
        ? (payload as Record<string, unknown>)
        : {};
    const modelId =
      typeof obj.modelId === "string" && obj.modelId.trim().length > 0
        ? obj.modelId.trim()
        : undefined;
    return { hasKey: await hasApiKey(host, modelId) };
  });

  host.ipc.handle("key.clear", async (payload): Promise<{ hasKey: boolean }> => {
    const obj =
      payload !== null && typeof payload === "object"
        ? (payload as Record<string, unknown>)
        : {};
    const modelId =
      typeof obj.modelId === "string" && obj.modelId.trim().length > 0
        ? obj.modelId.trim()
        : undefined;
    await clearApiKey(host, modelId);
    if (!modelId) {
      const current = await readConfig(host);
      if (current.defaultModelId) {
        await clearApiKey(host, current.defaultModelId);
      }
    }
    return { hasKey: false };
  });

  host.ipc.handle(
    "connection.test",
    async (payload): Promise<{ ok: boolean; error?: string }> => {
      const obj =
        payload !== null && typeof payload === "object"
          ? (payload as Record<string, unknown>)
          : {};
      const stored = await readConfig(host);
      const modelId =
        typeof obj.modelId === "string" && obj.modelId.trim().length > 0
          ? obj.modelId.trim()
          : undefined;
      const overrideProfile =
        obj.config !== undefined ? sanitizeProfile(obj.config, modelId ?? "test") : null;
      const storedProfile = modelId
        ? stored.models.find((item) => item.id === modelId)
        : stored.models.find((item) => item.id === stored.defaultModelId);
      const targetConfig = overrideProfile ?? storedProfile ?? stored;
      const keyOverride =
        typeof obj.apiKey === "string" && obj.apiKey.trim().length > 0
          ? obj.apiKey.trim()
          : undefined;
      const profileId = modelId ?? storedProfile?.id;
      const allowLegacy =
        profileId === undefined || profileId === stored.defaultModelId;
      return runConnectionTest(host, targetConfig, keyOverride, profileId, allowLegacy);
    },
  );

  host.ipc.handle("chat.turn", async (payload) => {
    if (payload === null || typeof payload !== "object") {
      throw new Error("Invalid chat request payload.");
    }
    const request = payload as ChatTurnRequest;
    const config = await readConfig(host);
    const chosenProfile = request.modelId
      ? config.models.find((item) => item.id === request.modelId)
      : config.models.find((item) => item.id === config.defaultModelId);
    const targetConfig = chosenProfile ?? config;
    const allowLegacy =
      chosenProfile === undefined || chosenProfile.id === config.defaultModelId;
    return executeChatStep(
      host,
      targetConfig,
      request,
      chosenProfile?.id,
      allowLegacy,
    );
  });
}

export function deactivate(): void {}
