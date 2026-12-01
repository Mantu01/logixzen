"use client";

import { useEffect, useState, useSyncExternalStore } from "react";
import {
  ASSISTANT_ADDON_ID,
  OFFICIAL_ASSISTANT_URL,
  type AddonInfo,
  type AddonInstallProgress,
  type SlotName,
} from "@/shared/addons";
import {
  getInstalledAddonsSnapshot,
  getServerAddonsSnapshot,
  getServerSlotSnapshot,
  getSlotSnapshot,
  setInstalledAddonsSnapshot,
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

export async function activateAssistantAddon(
  addon: AddonInfo | undefined,
): Promise<boolean> {
  const api = window.logixzen?.addons;
  if (!api) return false;
  if (addon !== undefined && !addon.enabled) {
    await api.enable(addon.id);
  } else {
    await api.installFromUrl(OFFICIAL_ASSISTANT_URL);
  }
  setInstalledAddonsSnapshot(await api.list());
  return true;
}

export function useAssistantProgress(
  includeCatalogUrl = false,
): [
  AddonInstallProgress | null,
  React.Dispatch<React.SetStateAction<AddonInstallProgress | null>>,
] {
  const [progress, setProgress] = useState<AddonInstallProgress | null>(null);

  useEffect(() => {
    const api = window.logixzen?.addons;
    if (!api) return;
    return api.onProgress((event) => {
      if (
        event.id === ASSISTANT_ADDON_ID ||
        event.id === undefined ||
        (includeCatalogUrl && event.url === OFFICIAL_ASSISTANT_URL)
      ) {
        setProgress(event);
      }
    });
  }, [includeCatalogUrl]);

  return [progress, setProgress];
}
