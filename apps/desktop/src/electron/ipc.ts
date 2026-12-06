import { BrowserWindow } from "electron";
import type { IpcMain } from "electron";
import { readFileSync, writeFileSync } from "node:fs";
import { isAbsolute } from "node:path";
import type { EngineOptionId } from "../shared/engines";
import { errorMessage } from "../shared/format";
import { addonManager } from "./addons/manager";
import { engineService } from "./engine/service";
import { registerDialogHandlers } from "./dialogs";
import { showBadgeNotification, showStreakNotification } from "./notifications";
import { fetchOfficialResource } from "./resources";
import { deleteSecret, retrieveSecret, storeSecret } from "./secrets";
import {
  deleteStoredValue,
  getStoredValue,
  listStoredPrefix,
  setStoredValue,
} from "./storage";
import { setupService } from "./service/setup-service";
import { jobManager } from "./service/jobs";
import {
  failureResult,
  isAuthorizedSender,
  isValidJobId,
  isValidOptionId,
  isValidStartJobRequest,
} from "./service/validate";

function senderWindow(event: Electron.IpcMainEvent): BrowserWindow | null {
  return BrowserWindow.fromWebContents(event.sender);
}

function assertSafeUserFilePath(filePath: unknown): string {
  if (
    typeof filePath !== "string" ||
    filePath.length === 0 ||
    filePath.includes("\0") ||
    !isAbsolute(filePath)
  ) {
    throw new Error("Invalid file path.");
  }
  return filePath;
}

export function registerIpcHandlers(
  ipc: IpcMain,
  waitForReady: () => Promise<void> = async () => {},
): void {
  const authHandle = <A extends unknown[], R>(
    channel: string,
    handler: (...args: A) => Promise<R> | R,
    awaitReady = false,
  ) => {
    ipc.handle(channel, async (event, ...args) => {
      if (!isAuthorizedSender(event)) {
        throw new Error("Request blocked: sender is not authorized.");
      }
      if (awaitReady) await waitForReady();
      return handler(...(args as A));
    });
  };

  authHandle("storage:get", (key: string) => getStoredValue(key));
  authHandle("storage:set", (key: string, value: string) => setStoredValue(key, value));
  authHandle("storage:delete", (key: string) => deleteStoredValue(key));
  authHandle("storage:list-prefix", (prefix: string) => listStoredPrefix(prefix));

  authHandle("secrets:store", (key: string, value: string) => storeSecret(key, value));
  authHandle("secrets:retrieve", (key: string) => retrieveSecret(key));
  authHandle("secrets:delete", (key: string) => deleteSecret(key));

  ipc.on("window:minimize", (event) => {
    if (isAuthorizedSender(event)) senderWindow(event)?.minimize();
  });
  ipc.on("window:maximize", (event) => {
    if (!isAuthorizedSender(event)) return;
    const window = senderWindow(event);
    if (window === null) return;
    if (window.isMaximized()) window.unmaximize();
    else window.maximize();
  });
  ipc.on("window:close", (event) => {
    if (isAuthorizedSender(event)) senderWindow(event)?.close();
  });

  authHandle(
    "database:initialize",
    (setupSql?: string, name?: string, reset?: boolean) =>
      engineService.initializeDatabase(setupSql, name, reset === true),
    true,
  );
  authHandle("database:execute", (sql: string) => engineService.runSql(sql), true);
  authHandle("database:use", (name: string) => engineService.useDatabase(name), true);
  authHandle("database:list", () => engineService.listDatabases(), true);
  authHandle("database:active", () => engineService.currentDatabase(), true);
  authHandle("database:get-schema", (force?: boolean) => engineService.getSchema(force === true), true);
  authHandle(
    "database:isolated-run",
    (setupSql: string, sql: string) => engineService.runIsolatedSql(setupSql, sql),
    true,
  );

  authHandle("files:read-text", (filePath: string) =>
    readFileSync(assertSafeUserFilePath(filePath), "utf8"),
  );
  authHandle("files:write-text", (filePath: string, content: string) => {
    writeFileSync(assertSafeUserFilePath(filePath), content, "utf8");
  });
  authHandle("resources:fetch", (file: unknown) =>
    fetchOfficialResource(file),
  );

  const guarded = <T>(handler: (...args: unknown[]) => Promise<T> | T) => {
    return async (event: Electron.IpcMainInvokeEvent, ...args: unknown[]) => {
      if (!isAuthorizedSender(event)) {
        return failureResult("permission", "Request blocked: sender is not authorized.", []);
      }
      try {
        await waitForReady();
        return await handler(...args);
      } catch (error) {
        return failureResult("runtime", errorMessage(error));
      }
    };
  };

  const optionHandler = (
    channel: string,
    action: (optionId: EngineOptionId) => Promise<unknown>,
  ) =>
    ipc.handle(
      channel,
      guarded(async (optionId) => {
        if (!isValidOptionId(optionId)) throw new Error("Unknown engine identifier.");
        return action(optionId);
      }),
    );

  const jobHandler = (
    channel: string,
    action: (jobId: string) => Promise<unknown>,
  ) =>
    ipc.handle(
      channel,
      guarded(async (jobId) => {
        if (!isValidJobId(jobId)) throw new Error("Invalid job identifier.");
        return action(jobId);
      }),
    );

  ipc.handle("setup:snapshot", guarded(() => setupService.getSnapshot()));
  ipc.handle("setup:refresh", guarded(() => setupService.refreshStatus()));
  ipc.handle("setup:catalog", guarded(() => setupService.getCatalog()));
  ipc.handle("setup:compatibility", guarded(() => setupService.getCompatibility()));
  ipc.handle("setup:installations", guarded(() => setupService.getInstallations()));
  ipc.handle("setup:active-engine", guarded(() => setupService.getActiveEngine()));
  ipc.handle("setup:storage-usage", guarded(() => setupService.getStorageUsage()));

  optionHandler("setup:verify-connection", (id) => setupService.verifyConnection(id));
  optionHandler("setup:switch", (id) => setupService.startJob({ optionId: id, kind: "switch" }));
  optionHandler("setup:uninstall", (id) => setupService.startJob({ optionId: id, kind: "uninstall" }));
  optionHandler("setup:remove-data", (id) => setupService.removeData(id));

  ipc.handle(
    "setup:start-job",
    guarded(async (request) => {
      if (!isValidStartJobRequest(request)) throw new Error("Invalid job request.");
      return setupService.startJob(request);
    }),
  );

  jobHandler("setup:cancel-job", (jobId) => setupService.cancelJob(jobId));
  jobHandler("setup:cleanup-job", (jobId) => setupService.cleanupJob(jobId));
  jobHandler("setup:check-waiting-job", (jobId) => setupService.checkWaitingJob(jobId));
  jobHandler("setup:get-job", (jobId) => setupService.getJob(jobId));

  ipc.handle(
    "setup:confirm-irreversible",
    guarded(async (jobId, proceed) => {
      if (!isValidJobId(jobId) || typeof proceed !== "boolean") {
        throw new Error("Invalid confirmation request.");
      }
      return setupService.confirmIrreversible(jobId, proceed);
    }),
  );

  ipc.handle("setup:subscribe-progress", (event) => {
    if (!isAuthorizedSender(event)) {
      return failureResult("permission", "Request blocked: sender is not authorized.", []);
    }
    jobManager.registerSubscriber(event.sender);
    return { ok: true as const, data: undefined };
  });

  authHandle("notifications:badge", (title: string, body: string) =>
    showBadgeNotification(title, body),
  );
  authHandle("notifications:streak", (streak: number) =>
    showStreakNotification(streak),
  );

  const addonGuarded = <T>(
    handler: (event: Electron.IpcMainInvokeEvent, ...args: unknown[]) => Promise<T> | T,
  ) => {
    return async (event: Electron.IpcMainInvokeEvent, ...args: unknown[]) => {
      if (!isAuthorizedSender(event)) {
        return { ok: false, error: "Request blocked: sender is not authorized." };
      }
      try {
        await waitForReady();
        return { ok: true, data: await handler(event, ...args) };
      } catch (error) {
        return { ok: false, error: errorMessage(error) };
      }
    };
  };

  ipc.handle("addons:list", addonGuarded(() => addonManager.list()));
  ipc.handle(
    "addons:install-url",
    addonGuarded((_event, url, expectedSha256) => {
      if (typeof url !== "string" || url.length === 0) {
        throw new Error("Add-on URL must be a non-empty string.");
      }
      if (expectedSha256 !== undefined && typeof expectedSha256 !== "string") {
        throw new Error("Invalid expected SHA-256 checksum.");
      }
      return addonManager.installFromUrl(url, expectedSha256);
    }),
  );

  const addonToggle = (channel: string, enabled: boolean) =>
    ipc.handle(
      channel,
      addonGuarded((_event, id) => {
        if (typeof id !== "string") throw new Error("Invalid add-on identifier.");
        return addonManager.setEnabled(id, enabled);
      }),
    );

  addonToggle("addons:enable", true);
  addonToggle("addons:disable", false);

  ipc.handle(
    "addons:uninstall",
    addonGuarded((_event, id, purgeData) => {
      if (typeof id !== "string") throw new Error("Invalid add-on identifier.");
      return addonManager.uninstall(id, purgeData === true);
    }),
  );
  ipc.handle(
    "addons:invoke",
    addonGuarded((_event, id, channel, payload) => {
      if (typeof id !== "string" || typeof channel !== "string") {
        throw new Error("Invalid add-on IPC invocation arguments.");
      }
      return addonManager.invoke(id, channel, payload);
    }),
  );

  registerDialogHandlers();
}
