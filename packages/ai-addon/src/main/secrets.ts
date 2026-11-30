import type { AddonMainHost } from "../shared/types";

const LEGACY_API_KEY_SECRET = "api_key";

function secretNameForModel(modelId?: string): string {
  const cleaned = modelId?.trim();
  if (!cleaned) return LEGACY_API_KEY_SECRET;
  const safe = cleaned.replace(/[^a-zA-Z0-9._-]+/g, "_");
  return `api_key:${safe}`;
}

export async function getApiKey(
  host: AddonMainHost,
  modelId?: string,
  allowLegacyFallback = true,
): Promise<string | null> {
  if (modelId) {
    const specific = await host.secrets.get(secretNameForModel(modelId));
    if (typeof specific === "string" && specific.trim().length > 0) {
      return specific.trim();
    }
    if (!allowLegacyFallback) return null;
  }
  const value = await host.secrets.get(LEGACY_API_KEY_SECRET);
  if (typeof value !== "string" || value.trim().length === 0) {
    return null;
  }
  return value.trim();
}

export async function hasApiKey(
  host: AddonMainHost,
  modelId?: string,
  allowLegacyFallback = true,
): Promise<boolean> {
  return (await getApiKey(host, modelId, allowLegacyFallback)) !== null;
}

export async function setApiKey(
  host: AddonMainHost,
  apiKey: string,
  modelId?: string,
): Promise<void> {
  const trimmed = apiKey.trim();
  if (trimmed.length === 0) {
    throw new Error("API key cannot be empty.");
  }
  await host.secrets.set(secretNameForModel(modelId), trimmed);
}

export async function clearApiKey(
  host: AddonMainHost,
  modelId?: string,
): Promise<void> {
  if (modelId) {
    await host.secrets.delete(secretNameForModel(modelId));
    return;
  }
  await host.secrets.delete(LEGACY_API_KEY_SECRET);
}
