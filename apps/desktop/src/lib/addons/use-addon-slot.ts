"use client";

import { useSyncExternalStore } from "react";
import type { AddonInfo, SlotName } from "@/shared/addons";
import {
  getInstalledAddonsSnapshot,
  getServerAddonsSnapshot,
  getServerSlotSnapshot,
  getSlotSnapshot,
  subscribeAddonsRegistry,
  subscribeSlotRegistry,
  type RegisteredSlotEntry,
} from "./registry";

export function useAddonSlot(slot: SlotName): readonly RegisteredSlotEntry[] {
  return useSyncExternalStore(
    subscribeSlotRegistry,
    () => getSlotSnapshot(slot),
    getServerSlotSnapshot,
  );
}

export function useInstalledAddons(): readonly AddonInfo[] {
  return useSyncExternalStore(
    subscribeAddonsRegistry,
    getInstalledAddonsSnapshot,
    getServerAddonsSnapshot,
  );
}

export function useHasAddon(addonId: string): boolean {
  const addons = useInstalledAddons();
  return addons.some(
    (addon) =>
      addon.id === addonId && addon.enabled && addon.state === "active",
  );
}
