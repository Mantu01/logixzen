import type {
  AddonMainHost,
  AiConfig,
  AiConfigView,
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

function defaultConfig(): AiConfig {
  return {
    provider: "openai",
    model: defaultModelForProvider("openai"),
    baseUrl: null,
    privacySettings: {
      sendSchemaOnly: true,
      sendHistory: true,
      sendProgress: true,
    },
  };
}

function sanitizeConfig(raw: unknown): AiConfig {
  const base = defaultConfig();
  if (raw === null || typeof raw !== "object" || Array.isArray(raw)) {
    return base;
  }
  const obj = raw as Record<string, unknown>;
  const provider =
    typeof obj.provider === "string" && VALID_PROVIDERS.has(obj.provider)
      ? (obj.provider as AiProvider)
      : base.provider;
  const model =
    typeof obj.model === "string" ? obj.model.trim() : defaultModelForProvider(provider);
  const baseUrl =
    typeof obj.baseUrl === "string" && obj.baseUrl.trim().length > 0
      ? obj.baseUrl.trim()
      : null;
  const privacyRaw =
    obj.privacySettings !== null &&
    typeof obj.privacySettings === "object" &&
    !Array.isArray(obj.privacySettings)
      ? (obj.privacySettings as Record<string, unknown>)
      : {};

  return {
    provider,
    model,
    baseUrl,
    privacySettings: {
      sendSchemaOnly: privacyRaw.sendSchemaOnly !== false,
      sendHistory: privacyRaw.sendHistory !== false,
      sendProgress: privacyRaw.sendProgress !== false,
    },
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

export async function activate(host: AddonMainHost): Promise<void> {
  host.ipc.handle("config.get", async (): Promise<AiConfigView> => {
    const config = await readConfig(host);
    return {
      ...config,
      hasKey: await hasApiKey(host),
    };
  });

  host.ipc.handle("config.set", async (payload): Promise<AiConfigView> => {
    const config = sanitizeConfig(payload);
    if (config.baseUrl !== null || config.provider === "custom") {
      resolveEndpointUrl(config.provider, config.baseUrl);
    }
    await host.storage.set(CONFIG_STORAGE_KEY, JSON.stringify(config));
    return {
      ...config,
      hasKey: await hasApiKey(host),
    };
  });

  host.ipc.handle("key.set", async (payload): Promise<{ hasKey: boolean }> => {
    const obj =
      payload !== null && typeof payload === "object"
        ? (payload as Record<string, unknown>)
        : {};
    if (typeof obj.apiKey !== "string") {
      throw new Error("Missing apiKey string.");
    }
    await setApiKey(host, obj.apiKey);
    return { hasKey: true };
  });

  host.ipc.handle("key.has", async (): Promise<{ hasKey: boolean }> => ({
    hasKey: await hasApiKey(host),
  }));

  host.ipc.handle("key.clear", async (): Promise<{ hasKey: boolean }> => {
    await clearApiKey(host);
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
      const overrideConfig = obj.config !== undefined ? sanitizeConfig(obj.config) : stored;
      const keyOverride =
        typeof obj.apiKey === "string" && obj.apiKey.trim().length > 0
          ? obj.apiKey.trim()
          : undefined;
      return runConnectionTest(host, overrideConfig, keyOverride);
    },
  );

  host.ipc.handle("chat.turn", async (payload) => {
    if (payload === null || typeof payload !== "object") {
      throw new Error("Invalid chat request payload.");
    }
    const config = await readConfig(host);
    return executeChatStep(host, config, payload as ChatTurnRequest);
  });
}

export function deactivate(): void {}
