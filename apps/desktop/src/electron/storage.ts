import { app } from "electron";
import {
  copyFileSync,
  existsSync,
  mkdirSync,
  promises as fsPromises,
  readFileSync,
  renameSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { dirname, join } from "node:path";

interface CacheEntry {
  entries: Record<string, string>;
  mode?: number;
  dirty: boolean;
  timer: ReturnType<typeof setTimeout> | null;
  writing: Promise<void>;
  flushingSync: boolean;
}

const kvCache = new Map<string, CacheEntry>();
let tempSeq = 0;

function nextTempFile(file: string): string {
  tempSeq += 1;
  return `${file}.${process.pid}.${tempSeq}.tmp`;
}

function storageFile(): string {
  return join(app.getPath("userData"), "storage.json");
}

function parseKvJson(raw: string): Record<string, string> {
  const parsed: unknown = JSON.parse(raw);
  if (parsed === null || typeof parsed !== "object" || Array.isArray(parsed)) {
    throw new Error("Invalid key-value store structure.");
  }
  const entries: Record<string, string> = {};
  for (const [key, value] of Object.entries(parsed)) {
    if (typeof value === "string") {
      entries[key] = value;
    }
  }
  return entries;
}

function backupCorruptFile(file: string): void {
  try {
    if (!existsSync(file)) return;
    copyFileSync(file, `${file}.corrupt.${Date.now()}.bak`);
  } catch {}
}

function getCacheEntry(file: string): CacheEntry {
  const existing = kvCache.get(file);
  if (existing !== undefined) return existing;
  let entries: Record<string, string> = {};
  if (existsSync(file)) {
    try {
      entries = parseKvJson(readFileSync(file, "utf8"));
    } catch {
      backupCorruptFile(file);
      entries = {};
    }
  }
  const created: CacheEntry = {
    entries,
    dirty: false,
    timer: null,
    writing: Promise.resolve(),
    flushingSync: false,
  };
  kvCache.set(file, created);
  return created;
}

function writeAtomicSync(file: string, payload: string, mode?: number): void {
  mkdirSync(dirname(file), { recursive: true });
  const temp = nextTempFile(file);
  try {
    writeFileSync(
      temp,
      payload,
      mode !== undefined ? { encoding: "utf8", mode } : "utf8",
    );
    renameSync(temp, file);
  } catch (error) {
    try {
      rmSync(temp, { force: true });
    } catch {}
    throw error;
  }
}

function scheduleFlush(file: string, entry: CacheEntry): void {
  entry.dirty = true;
  if (entry.timer !== null) return;
  entry.timer = setTimeout(() => {
    entry.timer = null;
    if (!entry.dirty || entry.flushingSync) return;
    const payload = JSON.stringify(entry.entries);
    const mode = entry.mode;
    entry.writing = entry.writing.then(async () => {
      if (entry.flushingSync) return;
      const temp = nextTempFile(file);
      try {
        await fsPromises.mkdir(dirname(file), { recursive: true });
        await fsPromises.writeFile(
          temp,
          payload,
          mode !== undefined ? { encoding: "utf8", mode } : "utf8",
        );
        if (entry.flushingSync) {
          await fsPromises.rm(temp, { force: true });
          return;
        }
        await fsPromises.rename(temp, file);
        if (JSON.stringify(entry.entries) === payload) {
          entry.dirty = false;
        } else if (entry.dirty && entry.timer === null && !entry.flushingSync) {
          scheduleFlush(file, entry);
        }
      } catch {
        try {
          await fsPromises.rm(temp, { force: true });
        } catch {}
      }
    });
  }, 50);
}

export function flushKvFilesSync(): void {
  for (const [file, entry] of kvCache.entries()) {
    entry.flushingSync = true;
    if (entry.timer !== null) {
      clearTimeout(entry.timer);
      entry.timer = null;
    }
    if (!entry.dirty) continue;
    entry.dirty = false;
    try {
      writeAtomicSync(file, JSON.stringify(entry.entries), entry.mode);
    } catch {}
  }
}

export function readKvFile(file: string): Record<string, string> {
  return { ...getCacheEntry(file).entries };
}

export function writeKvFile(
  file: string,
  entries: Record<string, string>,
  mode?: number,
): void {
  const entry = getCacheEntry(file);
  entry.entries = { ...entries };
  if (mode !== undefined) entry.mode = mode;
  scheduleFlush(file, entry);
}

export function deleteKvKey(file: string, key: string, mode?: number): void {
  const entry = getCacheEntry(file);
  if (!Object.prototype.hasOwnProperty.call(entry.entries, key)) return;
  delete entry.entries[key];
  if (mode !== undefined) entry.mode = mode;
  scheduleFlush(file, entry);
}

export function deleteKvPrefix(
  file: string,
  prefix: string,
  mode?: number,
): void {
  const entry = getCacheEntry(file);
  let changed = false;
  for (const key of Object.keys(entry.entries)) {
    if (key.startsWith(prefix)) {
      delete entry.entries[key];
      changed = true;
    }
  }
  if (changed) {
    if (mode !== undefined) entry.mode = mode;
    scheduleFlush(file, entry);
  }
}

export function getStoredValue(key: string): string | null {
  const entries = getCacheEntry(storageFile()).entries;
  return Object.prototype.hasOwnProperty.call(entries, key)
    ? entries[key]
    : null;
}

export function setStoredValue(key: string, value: string): void {
  const file = storageFile();
  const entry = getCacheEntry(file);
  if (entry.entries[key] === value) return;
  entry.entries[key] = value;
  scheduleFlush(file, entry);
}

export function deleteStoredValue(key: string): void {
  deleteKvKey(storageFile(), key);
}

export function deleteStoredPrefix(prefix: string): void {
  deleteKvPrefix(storageFile(), prefix);
}
