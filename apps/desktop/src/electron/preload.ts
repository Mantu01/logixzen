import { contextBridge, ipcRenderer } from "electron";
import type { DesktopApi, SqlResult } from "../shared/desktop-api";

interface AddonIpcEnvelope<T> {
  ok: boolean;
  data?: T;
  error?: string;
}

async function invokeAddon<T>(channel: string, ...args: unknown[]): Promise<T> {
  const result = (await ipcRenderer.invoke(
    channel,
    ...args,
  )) as AddonIpcEnvelope<T>;
  if (!result || result.ok !== true) {
    throw new Error(result?.error ?? "Extension operation failed.");
  }
  return result.data as T;
}

const api: DesktopApi = {
  window: {
    minimize: () => ipcRenderer.send("window:minimize"),
    maximize: () => ipcRenderer.send("window:maximize"),
    close: () => ipcRenderer.send("window:close"),
  },
  storage: {
    get: (key) => ipcRenderer.invoke("storage:get", key),
    set: (key, value) => ipcRenderer.invoke("storage:set", key, value),
    delete: (key) => ipcRenderer.invoke("storage:delete", key),
    listPrefix: (prefix) => ipcRenderer.invoke("storage:list-prefix", prefix),
  },
  secrets: {
    store: (key, value) => ipcRenderer.invoke("secrets:store", key, value),
    retrieve: (key) => ipcRenderer.invoke("secrets:retrieve", key),
    delete: (key) => ipcRenderer.invoke("secrets:delete", key),
  },
  dialog: {
    openFile: (options) => ipcRenderer.invoke("dialog:open-file", options),
    saveFile: (options) => ipcRenderer.invoke("dialog:save-file", options),
  },
  database: {
    initialize: (setupSql, name, reset) =>
      ipcRenderer.invoke("database:initialize", setupSql, name, reset),
    execute: (sql) => ipcRenderer.invoke("database:execute", sql),
    use: (name) => ipcRenderer.invoke("database:use", name),
    list: () => ipcRenderer.invoke("database:list"),
    active: () => ipcRenderer.invoke("database:active"),
    getSchema: (force) => ipcRenderer.invoke("database:get-schema", force),
    isolatedRun: (setupSql, sql) =>
      ipcRenderer.invoke("database:isolated-run", setupSql, sql) as Promise<
        SqlResult[]
      >,
  },
  files: {
    readText: (filePath) => ipcRenderer.invoke("files:read-text", filePath),
    writeText: (filePath, content) =>
      ipcRenderer.invoke("files:write-text", filePath, content),
  },
  resources: {
    fetch: (file) => ipcRenderer.invoke("resources:fetch", file),
  },
  setup: {
    snapshot: () => ipcRenderer.invoke("setup:snapshot"),
    catalog: () => ipcRenderer.invoke("setup:catalog"),
    compatibility: () => ipcRenderer.invoke("setup:compatibility"),
    installations: () => ipcRenderer.invoke("setup:installations"),
    refresh: () => ipcRenderer.invoke("setup:refresh"),
    verifyConnection: (optionId) =>
      ipcRenderer.invoke("setup:verify-connection", optionId),
    startJob: (request) => ipcRenderer.invoke("setup:start-job", request),
    cancelJob: (jobId) => ipcRenderer.invoke("setup:cancel-job", jobId),
    cleanupJob: (jobId) => ipcRenderer.invoke("setup:cleanup-job", jobId),
    checkWaitingJob: (jobId) =>
      ipcRenderer.invoke("setup:check-waiting-job", jobId),
    confirmIrreversible: (jobId, proceed) =>
      ipcRenderer.invoke("setup:confirm-irreversible", jobId, proceed),
    getJob: (jobId) => ipcRenderer.invoke("setup:get-job", jobId),
    subscribeProgress: (callback) => {
      const lastSequenceByJob = new Map<string, number>();
      const listener = (
        _event: Electron.IpcRendererEvent,
        progress: Parameters<typeof callback>[0],
      ): void => {
        const last = lastSequenceByJob.get(progress.jobId) ?? -1;
        if (progress.sequence <= last) return;
        lastSequenceByJob.set(progress.jobId, progress.sequence);
        callback(progress);
      };
      ipcRenderer.on("setup:progress", listener);
      void ipcRenderer.invoke("setup:subscribe-progress");
      return () => {
        ipcRenderer.removeListener("setup:progress", listener);
      };
    },
    switch: (optionId) => ipcRenderer.invoke("setup:switch", optionId),
    getActiveEngine: () => ipcRenderer.invoke("setup:active-engine"),
    storageUsage: () => ipcRenderer.invoke("setup:storage-usage"),
    uninstall: (optionId) => ipcRenderer.invoke("setup:uninstall", optionId),
    removeData: (optionId) => ipcRenderer.invoke("setup:remove-data", optionId),
  },
  addons: {
    list: () => invokeAddon("addons:list"),
    installFromUrl: (url, expectedSha256) =>
      invokeAddon("addons:install-url", url, expectedSha256),
    enable: (id) => invokeAddon("addons:enable", id),
    disable: (id) => invokeAddon("addons:disable", id),
    uninstall: (id, purgeData) =>
      invokeAddon("addons:uninstall", id, purgeData === true),
    invoke: (id, channel, payload) =>
      invokeAddon("addons:invoke", id, channel, payload),
    onChanged: (callback) => {
      const listener = (
        _event: Electron.IpcRendererEvent,
        addons: Parameters<typeof callback>[0],
      ): void => {
        callback(addons);
      };
      ipcRenderer.on("addons:changed", listener);
      return () => {
        ipcRenderer.removeListener("addons:changed", listener);
      };
    },
    onProgress: (callback) => {
      const listener = (
        _event: Electron.IpcRendererEvent,
        progress: Parameters<typeof callback>[0],
      ): void => {
        callback(progress);
      };
      ipcRenderer.on("addons:progress", listener);
      return () => {
        ipcRenderer.removeListener("addons:progress", listener);
      };
    },
    onEvent: (callback) => {
      const listener = (
        _event: Electron.IpcRendererEvent,
        payload: Parameters<typeof callback>[0],
      ): void => {
        callback(payload);
      };
      ipcRenderer.on("addons:event", listener);
      return () => {
        ipcRenderer.removeListener("addons:event", listener);
      };
    },
  },
  notifications: {
    badge: (title, body) =>
      ipcRenderer.invoke("notifications:badge", title, body),
    streak: (streak) => ipcRenderer.invoke("notifications:streak", streak),
  },
  menu: {
    onNavigate: (callback) => {
      const listener = (
        _event: Electron.IpcRendererEvent,
        path: string,
      ): void => {
        callback(path);
      };
      ipcRenderer.on("navigate", listener);
      return () => {
        ipcRenderer.removeListener("navigate", listener);
      };
    },
  },
};

contextBridge.exposeInMainWorld("logixzen", api);
