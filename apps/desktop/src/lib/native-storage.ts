import type { StateStorage } from "zustand/middleware";

async function getNative(key: string): Promise<string | null> {
  const bridge = typeof window !== "undefined" ? window.logixzen : undefined;
  if (bridge !== undefined) {
    try {
      const value = await bridge.storage.get(key);
      if (value !== null) return value;
    } catch {}
  }
  try {
    return typeof localStorage !== "undefined" ? localStorage.getItem(key) : null;
  } catch {
    return null;
  }
}

export const nativeStorage: StateStorage = {
  getItem: async (name) => getNative(name),
  setItem: async (name, value) => {
    const bridge = typeof window !== "undefined" ? window.logixzen : undefined;
    if (bridge !== undefined) {
      try {
        await bridge.storage.set(name, value);
      } catch {}
    }
    try {
      if (typeof localStorage !== "undefined") localStorage.setItem(name, value);
    } catch {}
  },
  removeItem: async (name) => {
    const bridge = typeof window !== "undefined" ? window.logixzen : undefined;
    if (bridge !== undefined) {
      try {
        await bridge.storage.delete(name);
      } catch {}
    }
    try {
      if (typeof localStorage !== "undefined") localStorage.removeItem(name);
    } catch {}
  },
};
