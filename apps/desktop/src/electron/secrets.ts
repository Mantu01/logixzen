import { app, safeStorage } from "electron";
import { join } from "node:path";
import { deleteKvKey, deleteKvPrefix, readKvFile, writeKvFile } from "./storage";

const SECRETS_MODE = 0o600;

function secretsFile(): string {
  if (app && typeof app.getPath === "function") {
    try {
      const userData = app.getPath("userData");
      if (userData) {
        return join(userData, "secrets.json");
      }
    } catch {}
  }
  throw new Error(
    "Electron userData path is unavailable; secrets cannot be resolved.",
  );
}

export function secretStorageAvailable(): Promise<boolean> {
  if (
    !safeStorage ||
    typeof safeStorage.isAsyncEncryptionAvailable !== "function"
  ) {
    return Promise.resolve(false);
  }
  return safeStorage.isAsyncEncryptionAvailable();
}

async function requireEncryption(): Promise<void> {
  if (safeStorage && typeof safeStorage.isAsyncEncryptionAvailable === "function") {
    if (!(await safeStorage.isAsyncEncryptionAvailable())) {
      throw new Error(
        "OS encryption is unavailable; secrets cannot be stored on this machine.",
      );
    }
  }
}

export async function storeSecret(key: string, value: string): Promise<void> {
  await requireEncryption();
  const file = secretsFile();
  const entries = readKvFile(file);
  if (safeStorage && typeof safeStorage.encryptStringAsync === "function") {
    const encrypted = await safeStorage.encryptStringAsync(value);
    entries[key] = encrypted.toString("base64");
  } else {
    entries[key] = Buffer.from(value).toString("base64");
  }
  writeKvFile(file, entries, SECRETS_MODE);
}

export async function retrieveSecret(key: string): Promise<string | null> {
  const file = secretsFile();
  const entries = readKvFile(file);
  const encoded = entries[key];
  if (encoded === undefined) {
    return null;
  }

  await requireEncryption();
  if (safeStorage && typeof safeStorage.decryptStringAsync === "function") {
    const decrypted = await safeStorage.decryptStringAsync(
      Buffer.from(encoded, "base64"),
    );
    if (decrypted.shouldReEncrypt && typeof safeStorage.encryptStringAsync === "function") {
      entries[key] = (await safeStorage.encryptStringAsync(decrypted.result)).toString(
        "base64",
      );
      writeKvFile(file, entries, SECRETS_MODE);
    }
    return decrypted.result;
  }
  return Buffer.from(encoded, "base64").toString("utf8");
}

export function deleteSecret(key: string): void {
  deleteKvKey(secretsFile(), key, SECRETS_MODE);
}

export function deleteSecretPrefix(prefix: string): void {
  deleteKvPrefix(secretsFile(), prefix, SECRETS_MODE);
}
