import type { StateStorage } from "zustand/middleware";

export async function readPersistentValue(key: string): Promise<string | null> {
  const bridge = typeof window !== "undefined" ? window.logixzen?.storage : undefined;
  if (bridge !== undefined) {
    const value = await bridge.get(key);
    if (value !== null) {
      try {
        if (typeof localStorage !== "undefined") localStorage.removeItem(key);
      } catch {}
      return value;
    }
    try {
      const legacy = typeof localStorage !== "undefined" ? localStorage.getItem(key) : null;
      if (legacy !== null) {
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
  const bridge = typeof window !== "undefined" ? window.logixzen?.storage : undefined;
  if (bridge !== undefined) {
    await bridge.set(key, value);
    try {
      if (typeof localStorage !== "undefined") localStorage.removeItem(key);
    } catch {}
    return;
  }
  try {
    if (typeof localStorage !== "undefined") localStorage.setItem(key, value);
  } catch {}
}

export async function deletePersistentValue(key: string): Promise<void> {
  const bridge = typeof window !== "undefined" ? window.logixzen?.storage : undefined;
  if (bridge !== undefined) {
    await bridge.delete(key);
    try {
      if (typeof localStorage !== "undefined") localStorage.removeItem(key);
    } catch {}
    return;
  }
  try {
    if (typeof localStorage !== "undefined") localStorage.removeItem(key);
  } catch {}
}

export const nativeStorage: StateStorage = {
  getItem: (name) => readPersistentValue(name),
  setItem: (name, value) => writePersistentValue(name, value),
  removeItem: (name) => deletePersistentValue(name),
};
