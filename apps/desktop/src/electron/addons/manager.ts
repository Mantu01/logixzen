import { BrowserWindow, Notification, app } from "electron";
import { createHash } from "node:crypto";
import {
  createWriteStream,
  existsSync,
  mkdirSync,
  promises as fsPromises,
  readFileSync,
  readdirSync,
  renameSync,
  rmSync,
  statSync,
  writeFileSync,
} from "node:fs";
import http from "node:http";
import https from "node:https";
import { createRequire } from "node:module";
import { dirname, join, resolve, sep } from "node:path";
import {
  ASSISTANT_ADDON_ID,
  OFFICIAL_ADDONS_CATALOG_URL as OFFICIAL_ADDONS_CATALOG_URL_DEFAULT,
  OFFICIAL_ASSISTANT_URL,
  type AddonInfo,
  type AddonInstallProgress,
  type AddonInstallResult,
} from "../../shared/addons";
import {
  addonDataDir,
  addonDir,
  addonsStagingDir,
  currentFile,
  versionDir,
} from "./paths";
import { ADDON_ID_RE, compareSemver, parseAndValidateManifest } from "./manifest";
import {
  loadAddonsState,
  loadPendingDeletions,
  mutateAddonsState,
  savePendingDeletions,
} from "./state";
import type {
  AddonCatalogEntry,
  AddonMainHost,
  AddonMainModule,
  AddonManifest,
  AddonPermission,
  AddonRecord,
} from "./types";
import { verifyAndExtractAddon } from "./extract";
import {
  verifyFileHashes,
  verifyFileHashesAsync,
  verifyManifestSignature,
} from "./verify";
import { errorMessage } from "../../shared/format";
import {
  deleteStoredPrefix,
  deleteStoredValue,
  getStoredValue,
  setStoredValue,
} from "../storage";
import {
  deleteSecret,
  deleteSecretPrefix,
  retrieveSecret,
  storeSecret,
} from "../secrets";

const ADDON_ARCHIVE_EXTENSION = ".lzxaddon";
const IPC_CHANNEL_RE = /^[a-z0-9][a-z0-9.-]{0,31}$/;
const MAX_IPC_PAYLOAD_BYTES = 64 * 1024 * 1024;
const IPC_TIMEOUT_MS = 60_000;
const DOWNLOAD_TIMEOUT_MS = 60_000;
const MAX_REDIRECTS = 5;

function resolveBundledAddonArchive(
  addonId: string,
): { archivePath: string; version?: string } | null {
  const fileName = `${addonId}${ADDON_ARCHIVE_EXTENSION}`;
  const candidates: string[] = [];
  if (typeof process.resourcesPath === "string" && process.resourcesPath.length > 0) {
    candidates.push(join(process.resourcesPath, "addons"));
  }
  try {
    if (app && typeof app.getAppPath === "function") {
      const appPath = app.getAppPath();
      candidates.push(
        join(appPath, "electron-addons"),
        join(appPath, "..", "..", "docs", "desktop", "addons"),
        join(appPath, "..", "..", "packages", "ai-addon", "build"),
      );
    }
  } catch {}
  candidates.push(
    resolve(__dirname, "../../../../docs/desktop/addons"),
    resolve(process.cwd(), "docs", "desktop", "addons"),
    resolve(process.cwd(), "packages", "ai-addon", "build"),
  );

  for (const dir of candidates) {
    const archivePath = join(dir, fileName);
    if (!existsSync(archivePath)) continue;
    let version: string | undefined;
    const catalogPath = join(dir, "catalog.json");
    if (existsSync(catalogPath)) {
      try {
        const list = JSON.parse(readFileSync(catalogPath, "utf8")) as unknown;
        if (Array.isArray(list)) {
          const hit = list.find(
            (item) =>
              item !== null &&
              typeof item === "object" &&
              (item as { id?: unknown }).id === addonId,
          ) as { version?: unknown } | undefined;
          if (typeof hit?.version === "string") {
            version = hit.version;
          }
        }
      } catch {}
    }
    return { archivePath, version };
  }
  return null;
}

const DEFAULT_CATALOG_URL =
  process.env.LOGIXZEN_ADDONS_CATALOG_URL ||
  OFFICIAL_ADDONS_CATALOG_URL_DEFAULT;

const nodeRequire = createRequire(__filename);

interface LoadedAddon {
  manifest: AddonManifest;
  module: AddonMainModule;
  dir: string;
  version: string;
}

function appVersionString(): string {
  try {
    if (app && typeof app.getVersion === "function") {
      return app.getVersion() || "0.1.0";
    }
  } catch {}
  return "0.1.0";
}

function appLocaleString(): string {
  try {
    if (app && typeof app.getLocale === "function") {
      return app.getLocale() || "en-US";
    }
  } catch {}
  return "en-US";
}

function isPackagedApp(): boolean {
  try {
    return Boolean(app && app.isPackaged);
  } catch {
    return false;
  }
}

function validateRemoteUrl(rawUrl: string): URL {
  let parsed: URL;
  try {
    parsed = new URL(rawUrl);
  } catch {
    throw new Error(`Invalid add-on download URL "${rawUrl}".`);
  }
  if (parsed.protocol === "https:") {
    return parsed;
  }
  const isLocalDevHost =
    parsed.protocol === "http:" &&
    (parsed.hostname === "127.0.0.1" || parsed.hostname === "localhost");
  if (!isPackagedApp() && isLocalDevHost) {
    return parsed;
  }
  throw new Error(`Blocked insecure add-on URL protocol "${parsed.protocol}".`);
}

function broadcast(channel: string, payload: unknown): void {
  try {
    if (!BrowserWindow || typeof BrowserWindow.getAllWindows !== "function") {
      return;
    }
    for (const window of BrowserWindow.getAllWindows()) {
      if (!window.isDestroyed() && !window.webContents.isDestroyed()) {
        window.webContents.send(channel, payload);
      }
    }
  } catch {}
}

function clearRequireCachePrefix(dirPath: string): void {
  const prefix = `${resolve(dirPath)}${sep}`;
  for (const key of Object.keys(nodeRequire.cache)) {
    if (key.startsWith(prefix)) {
      delete nodeRequire.cache[key];
    }
  }
}

function computeDirBytes(dirPath: string): number {
  if (!existsSync(dirPath)) return 0;
  let total = 0;
  for (const entry of readdirSync(dirPath, { withFileTypes: true })) {
    const fullPath = join(dirPath, entry.name);
    if (entry.isDirectory()) {
      total += computeDirBytes(fullPath);
    } else if (entry.isFile()) {
      total += statSync(fullPath).size;
    }
  }
  return total;
}

function toAddonInfo(record: AddonRecord): AddonInfo {
  return {
    id: record.id,
    name: record.name,
    description: record.description,
    version: record.version,
    kind: record.kind,
    enabled: record.enabled,
    state: record.state,
    ...(record.error !== undefined ? { error: record.error } : {}),
    slots: record.slots,
    permissions: record.permissions,
    ...(record.renderer !== undefined ? { renderer: record.renderer } : {}),
    styles: record.styles,
    installedAt: record.installedAt,
    updatedAt: record.updatedAt,
    bytesOnDisk: record.bytesOnDisk,
  };
}

function downloadToFile(
  urlString: string,
  destPath: string,
  onProgress: (downloadedBytes: number, totalBytes: number) => void,
  redirectCount = 0,
): Promise<string> {
  const parsed = validateRemoteUrl(urlString);
  const client = parsed.protocol === "https:" ? https : http;

  return new Promise((resolveDownload, rejectDownload) => {
    const request = client.get(
      parsed,
      {
        headers: {
          "User-Agent": "LogixZenDesktop/1.0",
          "Accept-Encoding": "identity",
        },
      },
      (response) => {
        const status = response.statusCode ?? 0;
        const location = response.headers.location;
        if (status >= 300 && status < 400 && location) {
          response.resume();
          if (redirectCount >= MAX_REDIRECTS) {
            rejectDownload(new Error("Too many redirects while fetching add-on."));
            return;
          }
          const nextUrl = new URL(location, parsed).toString();
          downloadToFile(nextUrl, destPath, onProgress, redirectCount + 1).then(
            resolveDownload,
            rejectDownload,
          );
          return;
        }
        if (status !== 200) {
          response.resume();
          rejectDownload(new Error(`Add-on download failed with HTTP ${status}.`));
          return;
        }

        const totalHeader = response.headers["content-length"];
        const totalBytes =
          typeof totalHeader === "string" && /^\d+$/.test(totalHeader)
            ? Number(totalHeader)
            : 0;
        let downloadedBytes = 0;
        const hash = createHash("sha256");

        mkdirSync(dirname(destPath), { recursive: true, mode: 0o700 });
        const writer = createWriteStream(destPath, { mode: 0o600 });

        const fail = (error: unknown): void => {
          writer.destroy();
          response.destroy();
          rejectDownload(
            error instanceof Error ? error : new Error(String(error)),
          );
        };

        response.setTimeout(DOWNLOAD_TIMEOUT_MS, () => {
          fail(new Error("Add-on download stalled."));
        });

        response.on("data", (chunk: Buffer) => {
          downloadedBytes += chunk.length;
          hash.update(chunk);
          onProgress(downloadedBytes, totalBytes);
        });

        response.on("error", fail);
        writer.on("error", fail);
        writer.on("finish", () => {
          if (totalBytes > 0 && downloadedBytes !== totalBytes) {
            rejectDownload(
              new Error(
                `Add-on download incomplete (expected ${totalBytes} bytes, got ${downloadedBytes}).`,
              ),
            );
            return;
          }
          resolveDownload(hash.digest("hex"));
        });
        response.pipe(writer);
      },
    );

    request.setTimeout(DOWNLOAD_TIMEOUT_MS, () => {
      request.destroy(new Error("Add-on download timed out."));
    });
    request.on("error", rejectDownload);
  });
}

export class AddonManager {
  private readonly loaded = new Map<string, LoadedAddon>();
  private readonly deferredDrivers = new Map<
    string,
    { manifest: AddonManifest; dir: string; record: AddonRecord }
  >();
  private readonly pendingDrivers = new Map<string, Promise<void>>();
  private readonly ipcHandlers = new Map<
    string,
    Map<string, (payload: unknown) => Promise<unknown> | unknown>
  >();
  private initialized = false;
  private opTail: Promise<unknown> = Promise.resolve();

  private withAddonLock<T>(task: () => Promise<T>): Promise<T> {
    const run = this.opTail.then(task, task);
    this.opTail = run.then(
      () => undefined,
      () => undefined,
    );
    return run;
  }

  private mutateAddonRecord(
    id: string,
    mutate: (record: AddonRecord) => void,
  ): void {
    mutateAddonsState((state) => {
      const item = state.addons.find((entry) => entry.id === id);
      if (item !== undefined) {
        mutate(item);
        item.updatedAt = new Date().toISOString();
      }
    });
  }

  private queuePendingDeletion(dirPath: string): void {
    const pending = loadPendingDeletions();
    if (!pending.includes(dirPath)) {
      pending.push(dirPath);
      savePendingDeletions(pending);
    }
  }

  private emitPhase(
    phase: "verify" | "extract" | "activate",
    totalBytes: number,
    id?: string,
    url?: string,
  ): void {
    this.emitProgress({
      id,
      url,
      phase,
      downloadedBytes: totalBytes,
      totalBytes,
      percent: null,
      determinate: false,
    });
  }

  public async initialize(): Promise<void> {
    if (this.initialized) return;
    this.initialized = true;
    this.sweepPendingDeletions();

    const state = loadAddonsState();
    for (const record of state.addons) {
      if (!record.enabled) {
        continue;
      }
      if (record.kind === "driver") {
        try {
          const verified = this.readSignedManifest(record);
          this.deferredDrivers.set(record.id, {
            manifest: verified.manifest,
            dir: verified.dir,
            record,
          });
        } catch (error) {
          this.recordActivationFailure(record.id, error);
        }
        continue;
      }
      try {
        await this.activateFromDisk(record);
      } catch (error) {
        this.recordActivationFailure(record.id, error);
      }
    }

    const assistantRecord = state.addons.find(
      (item) => item.id === ASSISTANT_ADDON_ID && item.enabled,
    );
    if (assistantRecord !== undefined) {
      const bundled = resolveBundledAddonArchive(ASSISTANT_ADDON_ID);
      if (
        bundled !== null &&
        bundled.version !== undefined &&
        compareSemver(bundled.version, assistantRecord.version) > 0
      ) {
        try {
          await this.installFromBuffer(
            readFileSync(bundled.archivePath),
            ASSISTANT_ADDON_ID,
            `bundled:${bundled.archivePath}`,
          );
        } catch {}
      }
    }
  }

  private recordActivationFailure(id: string, error: unknown): void {
    const message = errorMessage(error);
    this.mutateAddonRecord(id, (item) => {
      item.state = "failed";
      item.error = message;
    });
  }

  private sweepPendingDeletions(): void {
    const pending = loadPendingDeletions();
    if (pending.length === 0) return;
    const remaining: string[] = [];
    for (const dirPath of pending) {
      if (!existsSync(dirPath)) continue;
      try {
        rmSync(dirPath, { recursive: true, force: true });
      } catch {
        remaining.push(dirPath);
      }
    }
    savePendingDeletions(remaining);
  }

  private buildHost(manifest: AddonManifest, addonPath: string): AddonMainHost {
    const permissions = new Set<AddonPermission>(manifest.permissions);
    const ensurePermission = (permission: AddonPermission): void => {
      if (!permissions.has(permission)) {
        throw new Error(
          `Permission "${permission}" is required by add-on "${manifest.id}".`,
        );
      }
    };
    const keyPrefix = `addon:${manifest.id}:`;

    return {
      apiVersion: 1,
      id: manifest.id,
      addonPath,
      app: {
        version: appVersionString(),
        platform: process.platform,
        locale: appLocaleString(),
      },
      log: (level, message) => {
        const text = `[addon:${manifest.id}] ${message}`;
        if (level === "error") console.error(text);
        else if (level === "warn") console.warn(text);
        else console.info(text);
      },
      storage: {
        get: async (key) => {
          ensurePermission("storage");
          return getStoredValue(`${keyPrefix}${key}`);
        },
        set: async (key, value) => {
          ensurePermission("storage");
          setStoredValue(`${keyPrefix}${key}`, value);
        },
        delete: async (key) => {
          ensurePermission("storage");
          deleteStoredValue(`${keyPrefix}${key}`);
        },
      },
      secrets: {
        get: async (key) => {
          ensurePermission("secrets");
          return retrieveSecret(`${keyPrefix}${key}`);
        },
        set: async (key, value) => {
          ensurePermission("secrets");
          await storeSecret(`${keyPrefix}${key}`, value);
        },
        delete: async (key) => {
          ensurePermission("secrets");
          deleteSecret(`${keyPrefix}${key}`);
        },
      },
      net: {
        fetch: async (input, init) => {
          ensurePermission("network");
          const validated = validateRemoteUrl(input);
          return fetch(validated.toString(), init);
        },
      },
      notifications: {
        notify: async (title, body) => {
          ensurePermission("notifications");
          if (Notification && typeof Notification.isSupported === "function") {
            if (Notification.isSupported()) {
              new Notification({ title, body }).show();
            }
          }
        },
      },
      ipc: {
        handle: (channel, handler) => {
          if (!IPC_CHANNEL_RE.test(channel)) {
            throw new Error(
              `Invalid add-on IPC channel "${channel}" for "${manifest.id}".`,
            );
          }
          let handlers = this.ipcHandlers.get(manifest.id);
          if (handlers === undefined) {
            handlers = new Map();
            this.ipcHandlers.set(manifest.id, handlers);
          }
          handlers.set(channel, handler);
        },
        emit: (channel, payload) => {
          broadcast("addons:event", {
            id: manifest.id,
            channel,
            payload,
          });
        },
      },
    };
  }

  private readSignedManifest(record: AddonRecord): {
    manifest: AddonManifest;
    dir: string;
  } {
    let activeVersion = record.version;
    const pointer = currentFile(record.id);
    if (existsSync(pointer)) {
      const text = readFileSync(pointer, "utf8").trim();
      if (text.length > 0) {
        activeVersion = text;
      }
    }

    const dir = versionDir(record.id, activeVersion);
    const manifestPath = join(dir, "manifest.json");
    const sigPath = join(dir, "addon.sig");
    if (!existsSync(manifestPath) || !existsSync(sigPath)) {
      throw new Error(`Add-on files missing on disk for "${record.id}".`);
    }

    const manifest = parseAndValidateManifest(
      readFileSync(manifestPath),
      record.id,
      appVersionString(),
    );
    verifyManifestSignature(manifest, readFileSync(sigPath));
    return { manifest, dir };
  }

  private async verifyAndActivateAsync(
    manifest: AddonManifest,
    dir: string,
  ): Promise<void> {
    const baseDir = resolve(dir);
    await verifyFileHashesAsync(manifest, async (relPath) => {
      const target = resolve(baseDir, ...relPath.split("/"));
      if (!target.startsWith(`${baseDir}${sep}`) || !existsSync(target)) {
        return undefined;
      }
      return fsPromises.readFile(target);
    });
    await this.activateVerified(manifest, dir);
  }

  private async activateFromDisk(record: AddonRecord): Promise<void> {
    const { manifest, dir } = this.readSignedManifest(record);
    await this.verifyAndActivateAsync(manifest, dir);
  }

  private async activateVerified(
    manifest: AddonManifest,
    dir: string,
  ): Promise<void> {
    await this.deactivateLoaded(manifest.id);

    let loadedModule: AddonMainModule = {};
    if (manifest.main !== undefined) {
      const entryPath = resolve(dir, ...manifest.main.split("/"));
      const imported = nodeRequire(entryPath) as AddonMainModule;
      loadedModule =
        imported !== null && typeof imported === "object" ? imported : {};
      if (typeof loadedModule.activate === "function") {
        await loadedModule.activate(this.buildHost(manifest, dir));
      }
    }

    this.loaded.set(manifest.id, {
      manifest,
      module: loadedModule,
      dir,
      version: manifest.version,
    });

    const current = loadAddonsState().addons.find(
      (entry) => entry.id === manifest.id,
    );
    if (
      current !== undefined &&
      (current.state !== "active" || current.error !== undefined)
    ) {
      this.mutateAddonRecord(manifest.id, (item) => {
        item.state = "active";
        item.error = undefined;
      });
    }
  }

  private async deactivateLoaded(id: string): Promise<void> {
    this.ipcHandlers.delete(id);
    this.deferredDrivers.delete(id);
    const existing = this.loaded.get(id);
    if (existing !== undefined) {
      this.loaded.delete(id);
      if (typeof existing.module.deactivate === "function") {
        try {
          await existing.module.deactivate();
        } catch {}
      }
      clearRequireCachePrefix(existing.dir);
    }
  }

  public list(): AddonInfo[] {
    return loadAddonsState().addons.map(toAddonInfo);
  }

  public getActiveVersion(id: string): string | null {
    const entry = this.loaded.get(id);
    if (entry !== undefined) {
      return entry.version;
    }
    const record = loadAddonsState().addons.find((item) => item.id === id);
    if (record !== undefined && record.enabled && record.state === "active") {
      return record.version;
    }
    return null;
  }

  public isInstalled(id: string): boolean {
    return loadAddonsState().addons.some((item) => item.id === id);
  }

  public getAddonPath(id: string): string {
    if (!ADDON_ID_RE.test(id)) {
      throw new Error(`Invalid add-on identifier "${id}".`);
    }
    const loaded = this.loaded.get(id);
    if (loaded !== undefined) {
      return loaded.dir;
    }
    const record = loadAddonsState().addons.find((item) => item.id === id);
    if (record !== undefined) {
      return versionDir(id, record.version);
    }
    return addonDir(id);
  }

  private extractDriverExports<T>(
    driverAddonId: string,
    entry: LoadedAddon | undefined,
  ): T {
    if (entry === undefined) {
      throw new Error(
        `Driver add-on "${driverAddonId}" is not installed or active. Re-install this engine from Engines to install the required driver pack.`,
      );
    }
    if (entry.manifest.kind !== "driver" || entry.manifest.main === undefined) {
      throw new Error(
        `Add-on "${driverAddonId}" is not a valid database driver pack.`,
      );
    }
    if (entry.module.exports !== undefined) {
      return entry.module.exports as T;
    }
    return entry.module as T;
  }

  public async ensureDriverModule<T>(driverAddonId: string): Promise<T> {
    const cached = this.loaded.get(driverAddonId);
    if (cached !== undefined) {
      return this.extractDriverExports<T>(driverAddonId, cached);
    }

    let pending = this.pendingDrivers.get(driverAddonId);
    if (pending === undefined) {
      const deferred = this.deferredDrivers.get(driverAddonId);
      if (deferred !== undefined) {
        pending = (async () => {
          try {
            await this.verifyAndActivateAsync(deferred.manifest, deferred.dir);
            this.deferredDrivers.delete(driverAddonId);
          } catch (error) {
            this.deferredDrivers.delete(driverAddonId);
            this.recordActivationFailure(driverAddonId, error);
            throw error;
          } finally {
            this.pendingDrivers.delete(driverAddonId);
          }
        })();
        this.pendingDrivers.set(driverAddonId, pending);
      }
    }

    if (pending !== undefined) {
      await pending;
    }

    return this.extractDriverExports<T>(driverAddonId, this.loaded.get(driverAddonId));
  }

  public resolveDriverModule<T>(driverAddonId: string): T {
    let entry = this.loaded.get(driverAddonId);
    if (entry === undefined) {
      const deferred = this.deferredDrivers.get(driverAddonId);
      if (deferred !== undefined) {
        const baseDir = resolve(deferred.dir);
        verifyFileHashes(deferred.manifest, (relPath) => {
          const target = resolve(baseDir, ...relPath.split("/"));
          if (!target.startsWith(`${baseDir}${sep}`) || !existsSync(target)) {
            return undefined;
          }
          return readFileSync(target);
        });
        if (deferred.manifest.main !== undefined) {
          const entryPath = resolve(baseDir, ...deferred.manifest.main.split("/"));
          const imported = nodeRequire(entryPath) as AddonMainModule;
          const loadedModule =
            imported !== null && typeof imported === "object" ? imported : {};
          entry = {
            manifest: deferred.manifest,
            module: loadedModule,
            dir: deferred.dir,
            version: deferred.manifest.version,
          };
          this.loaded.set(driverAddonId, entry);
          this.deferredDrivers.delete(driverAddonId);
        }
      }
    }
    return this.extractDriverExports<T>(driverAddonId, entry);
  }

  public installFromFile(filePath: string): Promise<AddonInstallResult> {
    if (!existsSync(filePath)) {
      return Promise.reject(
        new Error(`Add-on file does not exist: ${filePath}`),
      );
    }
    return this.withAddonLock(() => {
      const archiveBytes = readFileSync(filePath);
      return this.installFromBuffer(archiveBytes, undefined);
    });
  }

  private async installFromBuffer(
    archiveBytes: Buffer,
    addonIdHint?: string,
    sourceUrl?: string,
  ): Promise<AddonInstallResult> {
    const stageId = `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;
    const stagingPath = join(addonsStagingDir(), stageId);

    try {
      this.emitPhase("verify", archiveBytes.length, addonIdHint, sourceUrl);

      const { manifest } = verifyAndExtractAddon(
        archiveBytes,
        stagingPath,
        appVersionString(),
      );

      this.emitPhase("extract", archiveBytes.length, manifest.id, sourceUrl);

      const targetVersionDir = versionDir(manifest.id, manifest.version);
      if (existsSync(targetVersionDir)) {
        await this.deactivateLoaded(manifest.id);
        try {
          rmSync(targetVersionDir, { recursive: true, force: true });
        } catch {
          throw new Error(
            `Cannot replace ${manifest.name} ${manifest.version} while native module files remain in use. Restart LogixZen and retry.`,
          );
        }
      }
      mkdirSync(dirname(targetVersionDir), { recursive: true, mode: 0o700 });
      renameSync(stagingPath, targetVersionDir);
      writeFileSync(currentFile(manifest.id), manifest.version, "utf8");
      mkdirSync(addonDataDir(manifest.id), { recursive: true, mode: 0o700 });

      const existing = loadAddonsState().addons.find(
        (item) => item.id === manifest.id,
      );
      const now = new Date().toISOString();
      const bytesOnDisk = computeDirBytes(targetVersionDir);

      const record: AddonRecord = {
        id: manifest.id,
        name: manifest.name,
        description: manifest.description,
        version: manifest.version,
        kind: manifest.kind,
        enabled: true,
        state: "active",
        slots: manifest.slots ?? [],
        permissions: manifest.permissions,
        ...(manifest.renderer !== undefined ? { renderer: manifest.renderer } : {}),
        styles: manifest.styles ?? [],
        installedAt: existing?.installedAt ?? now,
        updatedAt: now,
        bytesOnDisk,
      };

      mutateAddonsState((state) => {
        const index = state.addons.findIndex((item) => item.id === manifest.id);
        if (index >= 0) {
          state.addons[index] = record;
        } else {
          state.addons.push(record);
        }
      });

      this.emitPhase("activate", archiveBytes.length, manifest.id, sourceUrl);

      try {
        await this.activateVerified(manifest, targetVersionDir);
      } catch (error) {
        this.recordActivationFailure(manifest.id, error);
        this.emitChanged();
        throw error;
      }

      if (existing !== undefined && existing.version !== manifest.version) {
        const oldDir = versionDir(manifest.id, existing.version);
        if (existsSync(oldDir)) {
          try {
            rmSync(oldDir, { recursive: true, force: true });
          } catch {
            this.queuePendingDeletion(oldDir);
          }
        }
      }

      this.emitChanged();
      const updatedRecord =
        loadAddonsState().addons.find((item) => item.id === manifest.id) ??
        record;
      return { addon: toAddonInfo(updatedRecord) };
    } finally {
      if (existsSync(stagingPath)) {
        try {
          rmSync(stagingPath, { recursive: true, force: true });
        } catch {}
      }
    }
  }

  public installFromUrl(
    url: string,
    expectedSha256?: string,
    onProgress?: (progress: AddonInstallProgress) => void,
    addonIdHint?: string,
  ): Promise<AddonInstallResult> {
    return this.withAddonLock(async () => {
      const tempFile = join(
        addonsStagingDir(),
        `download-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}${ADDON_ARCHIVE_EXTENSION}`,
      );

      try {
        const bundled =
          addonIdHint === ASSISTANT_ADDON_ID || url === OFFICIAL_ASSISTANT_URL
            ? resolveBundledAddonArchive(ASSISTANT_ADDON_ID)
            : null;
        if (bundled !== null) {
          const bundledBytes = readFileSync(bundled.archivePath);
          const bundledSha = createHash("sha256")
            .update(bundledBytes)
            .digest("hex");
          if (
            expectedSha256 === undefined ||
            bundledSha.toLowerCase() === expectedSha256.toLowerCase()
          ) {
            return await this.installFromBuffer(
              bundledBytes,
              addonIdHint ?? ASSISTANT_ADDON_ID,
              url,
            );
          }
        }

        const actualSha256 = await downloadToFile(
          url,
          tempFile,
          (downloadedBytes, totalBytes) => {
            const percent =
              totalBytes > 0
                ? Math.min(100, Math.round((downloadedBytes / totalBytes) * 100))
                : null;
            const event: AddonInstallProgress = {
              id: addonIdHint,
              url,
              phase: "download",
              downloadedBytes,
              totalBytes,
              percent,
              determinate: totalBytes > 0,
            };
            onProgress?.(event);
            this.emitProgress(event);
          },
        );

        if (
          expectedSha256 !== undefined &&
          actualSha256.toLowerCase() !== expectedSha256.toLowerCase()
        ) {
          throw new Error(
            `Downloaded add-on SHA-256 mismatch (expected ${expectedSha256}, got ${actualSha256}).`,
          );
        }

        const archiveBytes = readFileSync(tempFile);
        return await this.installFromBuffer(archiveBytes, addonIdHint, url);
      } finally {
        if (existsSync(tempFile)) {
          try {
            rmSync(tempFile, { force: true });
          } catch {}
        }
      }
    });
  }

  public setEnabled(id: string, enabled: boolean): Promise<AddonInfo> {
    if (!ADDON_ID_RE.test(id)) {
      return Promise.reject(new Error(`Invalid add-on identifier "${id}".`));
    }
    return this.withAddonLock(async () => {
      const state = loadAddonsState();
      const record = state.addons.find((item) => item.id === id);
      if (record === undefined) {
        throw new Error(`Add-on "${id}" is not installed.`);
      }

      if (!enabled) {
        await this.deactivateLoaded(id);
        this.mutateAddonRecord(id, (target) => {
          target.enabled = false;
          target.state = "disabled";
          target.error = undefined;
        });
      } else {
        this.mutateAddonRecord(id, (target) => {
          target.enabled = true;
          target.error = undefined;
        });
        try {
          await this.activateFromDisk({ ...record, enabled: true });
        } catch (error) {
          this.recordActivationFailure(id, error);
        }
      }

      this.emitChanged();
      const latest = loadAddonsState().addons.find((item) => item.id === id);
      if (latest === undefined) {
        throw new Error(`Add-on "${id}" was removed.`);
      }
      return toAddonInfo(latest);
    });
  }

  public uninstall(id: string, purgeData = false): Promise<void> {
    if (!ADDON_ID_RE.test(id)) {
      return Promise.reject(new Error(`Invalid add-on identifier "${id}".`));
    }
    return this.withAddonLock(async () => {
      await this.deactivateLoaded(id);

      const dir = addonDir(id);
      if (existsSync(dir)) {
        try {
          rmSync(dir, { recursive: true, force: true });
        } catch {
          this.queuePendingDeletion(dir);
        }
      }

      if (purgeData) {
        const dataPath = addonDataDir(id);
        if (existsSync(dataPath)) {
          try {
            rmSync(dataPath, { recursive: true, force: true });
          } catch {}
        }
        try {
          deleteStoredPrefix(`addon:${id}:`);
        } catch {}
        try {
          deleteSecretPrefix(`addon:${id}:`);
        } catch {}
      }

      mutateAddonsState((state) => {
        state.addons = state.addons.filter((item) => item.id !== id);
      });
      this.emitChanged();
    });
  }

  public async invoke(
    id: string,
    channel: string,
    payload?: unknown,
  ): Promise<unknown> {
    if (!ADDON_ID_RE.test(id)) {
      throw new Error(`Invalid add-on identifier "${id}".`);
    }
    if (!IPC_CHANNEL_RE.test(channel)) {
      throw new Error(`Invalid add-on channel "${channel}".`);
    }
    const entry = this.loaded.get(id);
    if (entry === undefined) {
      throw new Error(`Add-on "${id}" is not active.`);
    }
    const handler = this.ipcHandlers.get(id)?.get(channel);
    if (handler === undefined) {
      throw new Error(
        `No IPC handler "${channel}" registered for add-on "${id}".`,
      );
    }

    if (payload !== undefined) {
      const encoded = JSON.stringify(payload);
      if (
        encoded !== undefined &&
        Buffer.byteLength(encoded, "utf8") > MAX_IPC_PAYLOAD_BYTES
      ) {
        throw new Error("Add-on IPC payload exceeds 64 MB limit.");
      }
    }

    if (channel.startsWith("chat.")) {
      return await Promise.resolve(handler(payload));
    }

    let timer: NodeJS.Timeout | null = null;
    try {
      const timeout = new Promise<never>((_resolve, reject) => {
        timer = setTimeout(() => {
          reject(
            new Error(`Add-on "${id}" call "${channel}" timed out after 60s.`),
          );
        }, IPC_TIMEOUT_MS);
      });
      return await Promise.race([Promise.resolve(handler(payload)), timeout]);
    } finally {
      if (timer !== null) {
        clearTimeout(timer);
      }
    }
  }

  public async fetchCatalog(
    catalogUrl = DEFAULT_CATALOG_URL,
  ): Promise<AddonCatalogEntry[]> {
    const validated = validateRemoteUrl(catalogUrl);
    const response = await fetch(validated.toString(), { cache: "no-store" });
    if (!response.ok) {
      throw new Error(`Catalog request failed with HTTP ${response.status}.`);
    }
    const parsed = (await response.json()) as unknown;
    if (!Array.isArray(parsed)) {
      throw new Error("Invalid add-on catalog format.");
    }
    return parsed.filter(
      (item): item is AddonCatalogEntry =>
        item !== null &&
        typeof item === "object" &&
        typeof (item as AddonCatalogEntry).id === "string" &&
        typeof (item as AddonCatalogEntry).version === "string" &&
        typeof (item as AddonCatalogEntry).downloadUrl === "string" &&
        typeof (item as AddonCatalogEntry).sha256 === "string",
    );
  }

  private emitChanged(): void {
    broadcast("addons:changed", this.list());
  }

  private emitProgress(progress: AddonInstallProgress): void {
    broadcast("addons:progress", progress);
  }
}

export const addonManager = new AddonManager();
