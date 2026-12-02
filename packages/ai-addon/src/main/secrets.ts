import type { AddonMainHost } from "../shared/types";

export type SecretKind = "model" | "provider";

function secretNameFor(id: string, kind: SecretKind = "model"): string {
  const safe = id.trim().replace(/[^a-zA-Z0-9._-]+/g, "_");
  if (safe.length === 0) {
    throw new Error(`${kind === "provider" ? "Provider" : "Model"} ID is required for API keys.`);
  }
  return kind === "provider" ? `provider_key:${safe}` : `api_key:${safe}`;
}

export async function getApiKey(
  host: AddonMainHost,
  id: string,
  kind: SecretKind = "model",
): Promise<string | null> {
  const value = await host.secrets.get(secretNameFor(id, kind));
  if (typeof value !== "string" || value.trim().length === 0) return null;
  return value.trim();
}

export async function setApiKey(
  host: AddonMainHost,
  apiKey: string,
  id: string,
  kind: SecretKind = "model",
): Promise<void> {
  const trimmed = apiKey.trim();
  if (trimmed.length === 0) throw new Error("API key cannot be empty.");
  await host.secrets.set(secretNameFor(id, kind), trimmed);
}

export async function clearApiKey(
  host: AddonMainHost,
  id: string,
  kind: SecretKind = "model",
): Promise<void> {
  await host.secrets.delete(secretNameFor(id, kind));
}
