import { join } from "node:path";
import { dataDir } from "../paths";

const SAFE_ID_RE = /^[a-z0-9]+(\.[a-z0-9-]+)+$/;
const SAFE_VERSION_RE = /^(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)$/;

function assertAddonId(id: string): string {
  if (!SAFE_ID_RE.test(id) || id.length > 64) {
    throw new Error(`Invalid add-on identifier "${id}".`);
  }
  return id;
}

function assertVersion(version: string): string {
  if (!SAFE_VERSION_RE.test(version)) {
    throw new Error(`Invalid add-on version "${version}".`);
  }
  return version;
}

export function addonsRoot(): string {
  return join(dataDir(), "addons");
}

export function addonDir(id: string): string {
  return join(addonsRoot(), "packages", assertAddonId(id));
}

export function versionDir(id: string, version: string): string {
  return join(addonDir(id), assertVersion(version));
}

export function currentFile(id: string): string {
  return join(addonDir(id), "current");
}

export function addonDataDir(id: string): string {
  return join(addonsRoot(), "data", assertAddonId(id));
}

export function addonsStagingDir(): string {
  return join(addonsRoot(), "staging");
}

export function addonsStateFile(): string {
  return join(addonsRoot(), "state.json");
}

export function pendingDeletionsFile(): string {
  return join(addonsRoot(), "pending-deletions.json");
}
