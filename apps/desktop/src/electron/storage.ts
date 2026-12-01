import { app } from "electron";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";

function storageFile(): string {
  return join(app.getPath("userData"), "storage.json");
}

export function readKvFile(file: string): Record<string, string> {
  try {
    const raw = readFileSync(file, "utf8");
    const parsed: unknown = JSON.parse(raw);
    if (
      parsed === null ||
      typeof parsed !== "object" ||
      Array.isArray(parsed)
    ) {
      return {};
    }

    const entries: Record<string, string> = {};
    for (const [key, value] of Object.entries(parsed)) {
      if (typeof value === "string") {
        entries[key] = value;
      }
    }
    return entries;
  } catch {
    return {};
  }
}

export function writeKvFile(
  file: string,
  entries: Record<string, string>,
  mode?: number,
): void {
  mkdirSync(dirname(file), { recursive: true });
  writeFileSync(
    file,
    `${JSON.stringify(entries, null, 2)}\n`,
    mode !== undefined ? { encoding: "utf8", mode } : "utf8",
  );
}

export function deleteKvKey(file: string, key: string, mode?: number): void {
  const entries = readKvFile(file);
  delete entries[key];
  writeKvFile(file, entries, mode);
}

export function deleteKvPrefix(
  file: string,
  prefix: string,
  mode?: number,
): void {
  const entries = readKvFile(file);
  let changed = false;
  for (const key of Object.keys(entries)) {
    if (key.startsWith(prefix)) {
      delete entries[key];
      changed = true;
    }
  }
  if (changed) {
    writeKvFile(file, entries, mode);
  }
}

export function getStoredValue(key: string): string | null {
  const entries = readKvFile(storageFile());
  return Object.prototype.hasOwnProperty.call(entries, key)
    ? entries[key]
    : null;
}

export function setStoredValue(key: string, value: string): void {
  const file = storageFile();
  const entries = readKvFile(file);
  entries[key] = value;
  writeKvFile(file, entries);
}

export function deleteStoredValue(key: string): void {
  deleteKvKey(storageFile(), key);
}

export function deleteStoredPrefix(prefix: string): void {
  deleteKvPrefix(storageFile(), prefix);
}
