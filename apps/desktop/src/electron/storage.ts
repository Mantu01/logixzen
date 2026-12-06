import {
  kvDelete,
  kvDeletePrefix,
  kvGet,
  kvListPrefix,
  kvSet,
} from "./app-db";

export function flushKvFilesSync(): void {}

export function getStoredValue(key: string): string | null {
  return kvGet(key);
}

export function setStoredValue(key: string, value: string): void {
  kvSet(key, value);
}

export function deleteStoredValue(key: string): void {
  kvDelete(key);
}

export function deleteStoredPrefix(prefix: string): void {
  kvDeletePrefix(prefix);
}

export function listStoredPrefix(prefix: string): Record<string, string> {
  return kvListPrefix(prefix);
}
