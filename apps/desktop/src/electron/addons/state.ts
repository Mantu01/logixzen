import {
  closeSync,
  existsSync,
  fsyncSync,
  mkdirSync,
  openSync,
  readFileSync,
  renameSync,
  writeFileSync,
} from "node:fs";
import { dirname } from "node:path";
import { addonsStateFile, pendingDeletionsFile } from "./paths";
import type { AddonRecord, AddonStateFile } from "./types";

function emptyState(): AddonStateFile {
  return { schemaVersion: 1, addons: [] };
}

function writeAtomic(filePath: string, payload: unknown): void {
  mkdirSync(dirname(filePath), { recursive: true, mode: 0o700 });
  const tempPath = `${filePath}.tmp`;
  writeFileSync(tempPath, `${JSON.stringify(payload, null, 2)}\n`, {
    encoding: "utf8",
    mode: 0o600,
  });
  const fd = openSync(tempPath, "r+");
  try {
    fsyncSync(fd);
  } finally {
    closeSync(fd);
  }
  renameSync(tempPath, filePath);
}

function isObject(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

function sanitizeRecord(raw: unknown): AddonRecord | null {
  if (!isObject(raw)) return null;
  if (
    typeof raw.id !== "string" ||
    typeof raw.name !== "string" ||
    typeof raw.description !== "string" ||
    typeof raw.version !== "string" ||
    (raw.kind !== "feature" && raw.kind !== "driver") ||
    typeof raw.enabled !== "boolean" ||
    (raw.state !== "active" &&
      raw.state !== "disabled" &&
      raw.state !== "failed")
  ) {
    return null;
  }

  return {
    id: raw.id,
    name: raw.name,
    description: raw.description,
    version: raw.version,
    kind: raw.kind,
    enabled: raw.enabled,
    state: raw.state,
    error: typeof raw.error === "string" ? raw.error : undefined,
    slots: Array.isArray(raw.slots)
      ? (raw.slots.filter((s) => typeof s === "string") as AddonRecord["slots"])
      : [],
    permissions: Array.isArray(raw.permissions)
      ? (raw.permissions.filter(
          (p) => typeof p === "string",
        ) as AddonRecord["permissions"])
      : [],
    renderer: typeof raw.renderer === "string" ? raw.renderer : undefined,
    styles: Array.isArray(raw.styles)
      ? raw.styles.filter((s): s is string => typeof s === "string")
      : [],
    installedAt:
      typeof raw.installedAt === "string"
        ? raw.installedAt
        : new Date().toISOString(),
    updatedAt:
      typeof raw.updatedAt === "string"
        ? raw.updatedAt
        : new Date().toISOString(),
    bytesOnDisk:
      typeof raw.bytesOnDisk === "number" && Number.isFinite(raw.bytesOnDisk)
        ? raw.bytesOnDisk
        : 0,
  };
}

export function loadAddonsState(): AddonStateFile {
  const file = addonsStateFile();
  if (!existsSync(file)) return emptyState();
  try {
    const parsed: unknown = JSON.parse(readFileSync(file, "utf8"));
    if (!isObject(parsed) || parsed.schemaVersion !== 1) return emptyState();
    const addons = Array.isArray(parsed.addons)
      ? parsed.addons
          .map(sanitizeRecord)
          .filter((item): item is AddonRecord => item !== null)
      : [];
    return { schemaVersion: 1, addons };
  } catch {
    return emptyState();
  }
}

export function saveAddonsState(state: AddonStateFile): void {
  writeAtomic(addonsStateFile(), state);
}

export function mutateAddonsState(
  updater: (state: AddonStateFile) => void,
): AddonStateFile {
  const state = loadAddonsState();
  updater(state);
  saveAddonsState(state);
  return state;
}

export function loadPendingDeletions(): string[] {
  const file = pendingDeletionsFile();
  if (!existsSync(file)) return [];
  try {
    const parsed: unknown = JSON.parse(readFileSync(file, "utf8"));
    if (!Array.isArray(parsed)) return [];
    return parsed.filter((item): item is string => typeof item === "string");
  } catch {
    return [];
  }
}

export function savePendingDeletions(paths: string[]): void {
  writeAtomic(pendingDeletionsFile(), paths);
}
