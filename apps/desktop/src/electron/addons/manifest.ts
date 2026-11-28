import { SUPPORTED_ADDON_API } from "./trust";
import type {
  AddonKind,
  AddonManifest,
  AddonPermission,
  SlotName,
} from "./types";

export const ADDON_ID_RE = /^[a-z0-9]+(\.[a-z0-9-]+)+$/;
export const SEMVER_RE = /^(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)$/;
const SHA256_HEX_RE = /^[a-f0-9]{64}$/;

const VALID_PERMISSIONS: ReadonlySet<string> = new Set<AddonPermission>([
  "network",
  "secrets",
  "storage",
  "notifications",
]);

const VALID_SLOTS: ReadonlySet<string> = new Set<SlotName>([
  "ai.drawer",
  "settings.sections",
  "editor:toolbar",
  "editor:drawer",
  "schema:toolbar",
  "schema:drawer",
  "learn:panel",
  "learn:drawer",
  "notes:panel",
  "notes:drawer",
  "settings:section",
  "databases:banner",
]);

const VALID_KINDS: ReadonlySet<string> = new Set<AddonKind>([
  "feature",
  "driver",
]);

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

export function isSafeRelativePath(rel: string): boolean {
  if (typeof rel !== "string" || rel.length === 0 || rel.length > 260) {
    return false;
  }
  if (
    rel.includes("\0") ||
    rel.includes("\\") ||
    rel.startsWith("/") ||
    /^[a-zA-Z]:/.test(rel)
  ) {
    return false;
  }
  const segments = rel.split("/");
  return segments.every(
    (segment) => segment.length > 0 && segment !== "." && segment !== "..",
  );
}

export function parseSemver(version: string): [number, number, number] {
  const match = SEMVER_RE.exec(version);
  if (match === null) {
    throw new Error(`Invalid semver "${version}". Expected X.Y.Z.`);
  }
  return [Number(match[1]), Number(match[2]), Number(match[3])];
}

export function compareSemver(a: string, b: string): number {
  const [aMaj, aMin, aPatch] = parseSemver(a);
  const [bMaj, bMin, bPatch] = parseSemver(b);
  if (aMaj !== bMaj) return aMaj > bMaj ? 1 : -1;
  if (aMin !== bMin) return aMin > bMin ? 1 : -1;
  if (aPatch !== bPatch) return aPatch > bPatch ? 1 : -1;
  return 0;
}

export function maxUncompressedBytesForKind(kind: AddonKind): number {
  return kind === "driver" ? 100 * 1024 * 1024 : 25 * 1024 * 1024;
}

export function parseAndValidateManifest(
  raw: string | Buffer,
  expectedId?: string,
  appVersion = "0.1.0",
): AddonManifest {
  let parsed: unknown;
  try {
    parsed = JSON.parse(typeof raw === "string" ? raw : raw.toString("utf8"));
  } catch {
    throw new Error("Invalid manifest.json: malformed JSON.");
  }

  if (!isPlainObject(parsed)) {
    throw new Error("Invalid manifest.json: root must be an object.");
  }

  const {
    id,
    name,
    description,
    version,
    apiVersion,
    minAppVersion,
    kind,
    main,
    renderer,
    styles,
    slots,
    permissions,
    files,
  } = parsed;

  if (typeof id !== "string" || id.length > 64 || !ADDON_ID_RE.test(id)) {
    throw new Error("Invalid add-on manifest id.");
  }
  if (expectedId !== undefined && id !== expectedId) {
    throw new Error(
      `Add-on archive folder "${expectedId}" does not match manifest id "${id}".`,
    );
  }
  if (typeof name !== "string" || name.trim().length === 0) {
    throw new Error("Invalid add-on manifest name.");
  }
  if (typeof description !== "string" || description.trim().length === 0) {
    throw new Error("Invalid add-on manifest description.");
  }
  if (typeof version !== "string" || !SEMVER_RE.test(version)) {
    throw new Error(`Invalid add-on version "${String(version)}".`);
  }
  if (apiVersion !== SUPPORTED_ADDON_API) {
    throw new Error(
      `Incompatible add-on apiVersion "${String(apiVersion)}" (expected ${SUPPORTED_ADDON_API}).`,
    );
  }
  if (typeof minAppVersion !== "string" || !SEMVER_RE.test(minAppVersion)) {
    throw new Error(`Invalid minAppVersion "${String(minAppVersion)}".`);
  }
  const normalizedAppVersion = SEMVER_RE.test(appVersion)
    ? appVersion
    : "0.1.0";
  if (compareSemver(normalizedAppVersion, minAppVersion) < 0) {
    throw new Error(
      `Add-on requires LogixZen >= ${minAppVersion} (current ${normalizedAppVersion}).`,
    );
  }
  if (typeof kind !== "string" || !VALID_KINDS.has(kind)) {
    throw new Error(`Invalid add-on kind "${String(kind)}".`);
  }
  const validatedKind = kind as AddonKind;

  if (main !== undefined) {
    if (
      typeof main !== "string" ||
      !isSafeRelativePath(main) ||
      !/\.(js|cjs|mjs)$/.test(main)
    ) {
      throw new Error(`Invalid add-on main entry "${String(main)}".`);
    }
  } else if (validatedKind === "driver") {
    throw new Error("Driver add-on must specify a valid main entry.");
  }

  if (renderer !== undefined) {
    if (
      typeof renderer !== "string" ||
      !isSafeRelativePath(renderer) ||
      !renderer.endsWith(".js")
    ) {
      throw new Error(`Invalid add-on renderer entry "${String(renderer)}".`);
    }
  }

  let validatedStyles: string[] | undefined;
  if (styles !== undefined) {
    if (!Array.isArray(styles)) {
      throw new Error("Invalid add-on manifest styles array.");
    }
    validatedStyles = styles.map((item) => {
      if (
        typeof item !== "string" ||
        !isSafeRelativePath(item) ||
        !item.endsWith(".css")
      ) {
        throw new Error(`Invalid add-on stylesheet path "${String(item)}".`);
      }
      return item;
    });
  }

  let validatedSlots: SlotName[] | undefined;
  if (slots !== undefined) {
    if (!Array.isArray(slots)) {
      throw new Error("Invalid add-on manifest slots array.");
    }
    validatedSlots = slots.map((slot) => {
      if (typeof slot !== "string" || !VALID_SLOTS.has(slot)) {
        throw new Error(`Unknown add-on slot "${String(slot)}".`);
      }
      return slot as SlotName;
    });
  }

  if (!Array.isArray(permissions)) {
    throw new Error("Add-on manifest permissions must be an array.");
  }
  const validatedPermissions: AddonPermission[] = [];
  for (const permission of permissions) {
    if (typeof permission !== "string" || !VALID_PERMISSIONS.has(permission)) {
      throw new Error(`Unknown permission "${String(permission)}".`);
    }
    if (!validatedPermissions.includes(permission as AddonPermission)) {
      validatedPermissions.push(permission as AddonPermission);
    }
  }

  if (!isPlainObject(files)) {
    throw new Error("Add-on manifest files must be an object.");
  }
  const validatedFiles: Record<string, string> = {};
  for (const [relPath, digest] of Object.entries(files)) {
    if (!isSafeRelativePath(relPath)) {
      throw new Error(`Unsafe file path "${relPath}" in manifest.files.`);
    }
    if (relPath === "manifest.json" || relPath === "addon.sig") {
      throw new Error(`Reserved metadata file "${relPath}" in manifest.files.`);
    }
    if (typeof digest !== "string" || !SHA256_HEX_RE.test(digest)) {
      throw new Error(`Invalid SHA-256 digest for "${relPath}".`);
    }
    validatedFiles[relPath] = digest;
  }

  if (main !== undefined && !(main in validatedFiles)) {
    throw new Error(`Entry file "${main}" is missing from manifest.files.`);
  }
  if (renderer !== undefined && !(renderer in validatedFiles)) {
    throw new Error(
      `Renderer file "${renderer}" is missing from manifest.files.`,
    );
  }
  for (const style of validatedStyles ?? []) {
    if (!(style in validatedFiles)) {
      throw new Error(
        `Stylesheet file "${style}" is missing from manifest.files.`,
      );
    }
  }

  return {
    id,
    name: name.trim(),
    description: description.trim(),
    version,
    apiVersion: SUPPORTED_ADDON_API,
    minAppVersion,
    kind: validatedKind,
    ...(main !== undefined ? { main } : {}),
    ...(renderer !== undefined ? { renderer } : {}),
    ...(validatedStyles !== undefined ? { styles: validatedStyles } : {}),
    ...(validatedSlots !== undefined ? { slots: validatedSlots } : {}),
    permissions: validatedPermissions,
    files: validatedFiles,
  };
}

function sortJsonValue(value: unknown): unknown {
  if (Array.isArray(value)) {
    return value.map(sortJsonValue);
  }
  if (isPlainObject(value)) {
    const out: Record<string, unknown> = {};
    for (const key of Object.keys(value).sort()) {
      const child = value[key];
      if (child !== undefined) {
        out[key] = sortJsonValue(child);
      }
    }
    return out;
  }
  return value;
}

export function canonicalManifestBytes(manifest: AddonManifest): Buffer {
  return Buffer.from(JSON.stringify(sortJsonValue(manifest)), "utf8");
}
