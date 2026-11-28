import type {
  AddonInfo,
  SlotName,
  SlotRegistration,
  SlotRenderFn,
} from "@/shared/addons";

export interface RegisteredSlotEntry {
  addonId: string;
  slot: SlotName;
  order: number;
  render: SlotRenderFn;
}

const slotMap = new Map<SlotName, Map<string, RegisteredSlotEntry[]>>();
const snapshotCache = new Map<SlotName, readonly RegisteredSlotEntry[]>();
const EMPTY_ENTRIES: readonly RegisteredSlotEntry[] = Object.freeze([]);
const listeners = new Set<() => void>();

let installedAddonsSnapshot: readonly AddonInfo[] = Object.freeze([]);
const addonListeners = new Set<() => void>();

function rebuildSlotSnapshot(slot: SlotName): void {
  const byAddon = slotMap.get(slot);
  if (byAddon === undefined || byAddon.size === 0) {
    snapshotCache.set(slot, EMPTY_ENTRIES);
    return;
  }
  const merged: RegisteredSlotEntry[] = [];
  for (const list of byAddon.values()) {
    merged.push(...list);
  }
  merged.sort((a, b) => a.order - b.order);
  snapshotCache.set(slot, Object.freeze(merged));
}

function notifySlotListeners(): void {
  for (const listener of listeners) {
    listener();
  }
}

export function registerAddonSlots(
  addonId: string,
  registrations: SlotRegistration[],
): void {
  unregisterAddonSlots(addonId);
  for (const item of registrations) {
    let byAddon = slotMap.get(item.slot);
    if (byAddon === undefined) {
      byAddon = new Map();
      slotMap.set(item.slot, byAddon);
    }
    const existing = byAddon.get(addonId) ?? [];
    existing.push({
      addonId,
      slot: item.slot,
      order: item.order ?? 100,
      render: item.render,
    });
    byAddon.set(addonId, existing);
    rebuildSlotSnapshot(item.slot);
  }
  notifySlotListeners();
}

export function unregisterAddonSlots(addonId: string): void {
  let changed = false;
  for (const [slot, byAddon] of slotMap.entries()) {
    if (byAddon.delete(addonId)) {
      rebuildSlotSnapshot(slot);
      changed = true;
    }
  }
  if (changed) {
    notifySlotListeners();
  }
}

export function subscribeSlotRegistry(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

export function getSlotSnapshot(
  slot: SlotName,
): readonly RegisteredSlotEntry[] {
  return snapshotCache.get(slot) ?? EMPTY_ENTRIES;
}

export function getServerSlotSnapshot(): readonly RegisteredSlotEntry[] {
  return EMPTY_ENTRIES;
}

export function setInstalledAddonsSnapshot(addons: AddonInfo[]): void {
  installedAddonsSnapshot = Object.freeze([...addons]);
  for (const listener of addonListeners) {
    listener();
  }
}

export function subscribeAddonsRegistry(listener: () => void): () => void {
  addonListeners.add(listener);
  return () => {
    addonListeners.delete(listener);
  };
}

export function getInstalledAddonsSnapshot(): readonly AddonInfo[] {
  return installedAddonsSnapshot;
}

export function getServerAddonsSnapshot(): readonly AddonInfo[] {
  return EMPTY_LIST_SNAPSHOT;
}

const EMPTY_LIST_SNAPSHOT: readonly AddonInfo[] = Object.freeze([]);
