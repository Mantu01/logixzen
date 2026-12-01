import type { AddonMainHost } from "../shared/types";

function secretNameForModel(modelId: string): string {
  const safe = modelId.trim().replace(/[^a-zA-Z0-9._-]+/g, "_");
  if (safe.length === 0) throw new Error("Model ID is required for API keys.");
  return `api_key:${safe}`;
}

export async function getApiKey(
  host: AddonMainHost,
  modelId: string,
): Promise<string | null> {
  const value = await host.secrets.get(secretNameForModel(modelId));
  if (typeof value !== "string" || value.trim().length === 0) return null;
  return value.trim();
}

export async function hasApiKey(
  host: AddonMainHost,
  modelId: string,
): Promise<boolean> {
  return (await getApiKey(host, modelId)) !== null;
}

export async function setApiKey(
  host: AddonMainHost,
  apiKey: string,
  modelId: string,
): Promise<void> {
  const trimmed = apiKey.trim();
  if (trimmed.length === 0) throw new Error("API key cannot be empty.");
  await host.secrets.set(secretNameForModel(modelId), trimmed);
}

export async function clearApiKey(
  host: AddonMainHost,
  modelId: string,
): Promise<void> {
  await host.secrets.delete(secretNameForModel(modelId));
}
