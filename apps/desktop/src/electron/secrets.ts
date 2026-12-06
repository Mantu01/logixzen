import { safeStorage } from "electron";
import {
  secretDelete,
  secretDeletePrefix,
  secretGet,
  secretSet,
} from "./app-db";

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
  if (safeStorage && typeof safeStorage.encryptStringAsync === "function") {
    const encrypted = await safeStorage.encryptStringAsync(value);
    secretSet(key, encrypted.toString("base64"));
    return;
  }
  secretSet(key, Buffer.from(value).toString("base64"));
}

export async function retrieveSecret(key: string): Promise<string | null> {
  const encoded = secretGet(key);
  if (encoded === null) {
    return null;
  }

  await requireEncryption();
  if (safeStorage && typeof safeStorage.decryptStringAsync === "function") {
    const decrypted = await safeStorage.decryptStringAsync(
      Buffer.from(encoded, "base64"),
    );
    if (
      decrypted.shouldReEncrypt &&
      typeof safeStorage.encryptStringAsync === "function"
    ) {
      const refreshed = await safeStorage.encryptStringAsync(decrypted.result);
      secretSet(key, refreshed.toString("base64"));
    }
    return decrypted.result;
  }
  return Buffer.from(encoded, "base64").toString("utf8");
}

export function deleteSecret(key: string): void {
  secretDelete(key);
}

export function deleteSecretPrefix(prefix: string): void {
  secretDeletePrefix(prefix);
}
