import type { StateStorage } from "zustand/middleware";

export const UI_PREF_EVENT = "logixzen:ui-pref-change";

const WRITE_COALESCE_MS = 120;
const pendingWrites = new Map<
  string,
  { value: string; timer: ReturnType<typeof setTimeout> | null }
>();
const uiPrefCache = new Map<string, string>();
let flushListenersBound = false;
let uiPrefsHydrated = false;
let hydratePromise: Promise<void> | null = null;

function flushPendingKey(key: string): void {
  const entry = pendingWrites.get(key);
  if (!entry) return;
  if (entry.timer !== null) {
    clearTimeout(entry.timer);
    entry.timer = null;
  }
  pendingWrites.delete(key);
  const bridge =
    typeof window !== "undefined" ? window.logixzen?.storage : undefined;
  if (bridge !== undefined) {
    void bridge.set(key, entry.value);
  }
}

function flushAllPendingWrites(): void {
  for (const key of Array.from(pendingWrites.keys())) {
    flushPendingKey(key);
  }
}

function ensureFlushListeners(): void {
  if (flushListenersBound || typeof window === "undefined") return;
  flushListenersBound = true;
  window.addEventListener("pagehide", flushAllPendingWrites);
  window.addEventListener("beforeunload", flushAllPendingWrites);
}

function removeBrowserLocalKey(key: string): void {
  try {
    if (typeof localStorage !== "undefined") localStorage.removeItem(key);
  } catch {}
}

export async function hydrateUiPrefs(): Promise<void> {
  if (uiPrefsHydrated) return;
  if (hydratePromise !== null) return hydratePromise;
  const bridge =
    typeof window !== "undefined" ? window.logixzen?.storage : undefined;
  if (bridge === undefined) {
    uiPrefsHydrated = true;
    return;
  }
  hydratePromise = (async () => {
    try {
      const stored = await bridge.listPrefix("logixzen.");
      for (const [key, value] of Object.entries(stored)) {
        uiPrefCache.set(key, value);
        removeBrowserLocalKey(key);
      }
      if (typeof localStorage !== "undefined") {
        const legacyKeys: string[] = [];
        for (let i = 0; i < localStorage.length; i += 1) {
          const key = localStorage.key(i);
          if (key && key.startsWith("logixzen.")) legacyKeys.push(key);
        }
        for (const key of legacyKeys) {
          const legacyVal = localStorage.getItem(key);
          if (legacyVal !== null && !uiPrefCache.has(key)) {
            uiPrefCache.set(key, legacyVal);
            await bridge.set(key, legacyVal);
          }
          localStorage.removeItem(key);
        }
      }
    } catch {}
    uiPrefsHydrated = true;
    if (typeof window !== "undefined") {
      window.dispatchEvent(new CustomEvent(UI_PREF_EVENT, { detail: "*" }));
    }
  })();
  return hydratePromise;
}

export function readUiPref(key: string): string | null {
  if (uiPrefCache.has(key)) return uiPrefCache.get(key) ?? null;
  const pending = pendingWrites.get(key);
  if (pending !== undefined) return pending.value;
  try {
    if (typeof localStorage !== "undefined") {
      const legacy = localStorage.getItem(key);
      if (legacy !== null) {
        uiPrefCache.set(key, legacy);
        const bridge =
          typeof window !== "undefined" ? window.logixzen?.storage : undefined;
        if (bridge !== undefined) {
          void writePersistentValue(key, legacy);
          localStorage.removeItem(key);
        }
        return legacy;
      }
    }
  } catch {}
  return null;
}

export function writeUiPref(key: string, value: string): void {
  if (uiPrefCache.get(key) === value) return;
  uiPrefCache.set(key, value);
  if (typeof window !== "undefined") {
    window.dispatchEvent(new CustomEvent(UI_PREF_EVENT, { detail: key }));
  }
  void writePersistentValue(key, value);
}

export function removeUiPref(key: string): void {
  uiPrefCache.delete(key);
  if (typeof window !== "undefined") {
    window.dispatchEvent(new CustomEvent(UI_PREF_EVENT, { detail: key }));
  }
  void deletePersistentValue(key);
}

export async function readPersistentValue(key: string): Promise<string | null> {
  const pending = pendingWrites.get(key);
  if (pending !== undefined) return pending.value;
  const bridge =
    typeof window !== "undefined" ? window.logixzen?.storage : undefined;
  if (bridge !== undefined) {
    const value = await bridge.get(key);
    if (value !== null) {
      if (key.startsWith("logixzen.")) uiPrefCache.set(key, value);
      removeBrowserLocalKey(key);
      return value;
    }
    try {
      const legacy =
        typeof localStorage !== "undefined" ? localStorage.getItem(key) : null;
      if (legacy !== null) {
        if (key.startsWith("logixzen.")) uiPrefCache.set(key, legacy);
        await bridge.set(key, legacy);
        localStorage.removeItem(key);
        return legacy;
      }
    } catch {}
    return null;
  }
  try {
    return typeof localStorage !== "undefined" ? localStorage.getItem(key) : null;
  } catch {
    return null;
  }
}

export async function writePersistentValue(
  key: string,
  value: string,
): Promise<void> {
  if (key.startsWith("logixzen.")) uiPrefCache.set(key, value);
  const bridge =
    typeof window !== "undefined" ? window.logixzen?.storage : undefined;
  if (bridge !== undefined) {
    ensureFlushListeners();
    removeBrowserLocalKey(key);
    const existing = pendingWrites.get(key);
    if (existing?.timer !== null && existing?.timer !== undefined) {
      clearTimeout(existing.timer);
    }
    const timer = setTimeout(() => {
      flushPendingKey(key);
    }, WRITE_COALESCE_MS);
    pendingWrites.set(key, { value, timer });
    return;
  }
  try {
    if (typeof localStorage !== "undefined") localStorage.setItem(key, value);
  } catch {}
}

export async function deletePersistentValue(key: string): Promise<void> {
  uiPrefCache.delete(key);
  const existing = pendingWrites.get(key);
  if (existing) {
    if (existing.timer !== null) clearTimeout(existing.timer);
    pendingWrites.delete(key);
  }
  const bridge =
    typeof window !== "undefined" ? window.logixzen?.storage : undefined;
  if (bridge !== undefined) {
    await bridge.delete(key);
    removeBrowserLocalKey(key);
    return;
  }
  removeBrowserLocalKey(key);
}

export const nativeStorage: StateStorage = {
  getItem: (name) => readPersistentValue(name),
  setItem: (name, value) => writePersistentValue(name, value),
  removeItem: (name) => deletePersistentValue(name),
};
