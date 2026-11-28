import type { AddonMainHost } from "../shared/types";

const API_KEY_SECRET = "api_key";

export async function getApiKey(host: AddonMainHost): Promise<string | null> {
  const value = await host.secrets.get(API_KEY_SECRET);
  if (typeof value !== "string" || value.trim().length === 0) {
    return null;
  }
  return value.trim();
}

export async function hasApiKey(host: AddonMainHost): Promise<boolean> {
  return (await getApiKey(host)) !== null;
}

export async function setApiKey(
  host: AddonMainHost,
  apiKey: string,
): Promise<void> {
  const trimmed = apiKey.trim();
  if (trimmed.length === 0) {
    throw new Error("API key cannot be empty.");
  }
  await host.secrets.set(API_KEY_SECRET, trimmed);
}

export async function clearApiKey(host: AddonMainHost): Promise<void> {
  await host.secrets.delete(API_KEY_SECRET);
}
