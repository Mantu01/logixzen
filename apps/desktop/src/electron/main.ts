import { BrowserWindow, app, ipcMain, net, protocol, shell } from "electron";
import { existsSync, readFileSync, statSync, writeFileSync } from "node:fs";
import http from "node:http";
import { join, resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { registerIpcHandlers } from "./ipc";
import { buildApplicationMenu } from "./menu";
import { prepareInstallState } from "./state/startup";
import { createTray, destroyTray } from "./tray";
import { engineService } from "./engine/service";
import { addonManager } from "./addons/manager";
import { ADDON_SCHEME, registerAddonProtocol } from "./addons/protocol";

const DEV_SERVER_URL = "http://localhost:3000";
const APP_SCHEME = "logixzen";
const APP_ORIGIN = `${APP_SCHEME}://app`;
const EXPORT_DIR = join(__dirname, "../../out");
const MAX_DEV_ATTEMPTS = 60;
const DEV_RETRY_MS = 500;

let mainWindow: BrowserWindow | null = null;

protocol.registerSchemesAsPrivileged([
  {
    scheme: APP_SCHEME,
    privileges: { standard: true, secure: true, supportFetchAPI: true },
  },
  {
    scheme: ADDON_SCHEME,
    privileges: { standard: true, secure: true, supportFetchAPI: true },
  },
]);

function delay(ms: number): Promise<void> {
  return new Promise((done) => {
    setTimeout(done, ms);
  });
}

function resolveExportFile(pathname: string): string {
  const decoded = decodeURIComponent(pathname);
  const relative = decoded.startsWith("/") ? decoded.slice(1) : decoded;
  const candidates = [
    relative,
    `${relative}.html`,
    join(relative, "index.html"),
  ];

  for (const candidate of candidates) {
    const file = resolve(EXPORT_DIR, candidate);
    if (!file.startsWith(resolve(EXPORT_DIR))) {
      continue;
    }
    if (existsSync(file) && statSync(file).isFile()) {
      return file;
    }
  }

  return join(EXPORT_DIR, "index.html");
}

function registerAppProtocol(): void {
  protocol.handle(APP_SCHEME, (request) => {
    const { pathname } = new URL(request.url);
    return net.fetch(pathToFileURL(resolveExportFile(pathname)).toString());
  });
}

function navigate(path: string): void {
  const window = mainWindow;
  if (window === null) {
    return;
  }
  window.show();
  window.focus();
  if (app.isPackaged || window.webContents.getURL().startsWith(DEV_SERVER_URL)) {
    window.webContents.send("navigate", path);
  } else {
    void window.loadURL(`${DEV_SERVER_URL}${path}`);
  }
}

function isDevServerReady(url: string): Promise<boolean> {
  return new Promise((done) => {
    const request = http.get(url, (response) => {
      response.resume();
      done((response.statusCode ?? 500) < 500);
    });
    request.setTimeout(1000, () => {
      request.destroy();
      done(false);
    });
    request.on("error", () => done(false));
  });
}

async function loadDevServer(window: BrowserWindow): Promise<void> {
  for (let attempt = 0; attempt < MAX_DEV_ATTEMPTS; attempt += 1) {
    if (window.isDestroyed()) {
      return;
    }
    if (await isDevServerReady(DEV_SERVER_URL)) {
      try {
        await window.loadURL(DEV_SERVER_URL);
        return;
      } catch {}
    }
    await delay(DEV_RETRY_MS);
  }

  const message =
    "Could not reach http://localhost:3000. Start the dev server with `pnpm dev`.";
  await window.loadURL(
    `data:text/html;charset=utf-8,${encodeURIComponent(message)}`,
  );
}

function sanitizeDevToolsPreferences(): void {
  try {
    const prefsPath = join(app.getPath("userData"), "Preferences");
    if (!existsSync(prefsPath)) return;
    const raw = JSON.parse(readFileSync(prefsPath, "utf8")) as Record<
      string,
      unknown
    >;
    const electron = raw.electron as Record<string, unknown> | undefined;
    const devtools = electron?.devtools as Record<string, unknown> | undefined;
    const prefs = devtools?.preferences as Record<string, unknown> | undefined;
    if (!prefs) return;
    let changed = false;
    if (prefs["panel-selected-tab"] === '"resources"') {
      delete prefs["panel-selected-tab"];
      changed = true;
    }
    if ("resources-last-selected-element-path" in prefs) {
      delete prefs["resources-last-selected-element-path"];
      changed = true;
    }
    if (changed) {
      writeFileSync(prefsPath, JSON.stringify(raw), "utf8");
    }
  } catch {}
}

function createWindow(): BrowserWindow {
  if (mainWindow !== null && !mainWindow.isDestroyed()) {
    if (mainWindow.isMinimized()) {
      mainWindow.restore();
    }
    mainWindow.show();
    mainWindow.focus();
    return mainWindow;
  }

  const window = new BrowserWindow({
    width: 1280,
    height: 820,
    minWidth: 640,
    minHeight: 480,
    show: false,
    frame: false,
    backgroundColor: "#0d1117",
    title: "LogixZen",
    webPreferences: {
      preload: join(__dirname, "preload.js"),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
    },
  });

  window.webContents.setBackgroundThrottling(true);
  mainWindow = window;

  window.once("ready-to-show", () => {
    window.show();
  });

  window.on("closed", () => {
    if (mainWindow === window) {
      mainWindow = null;
    }
  });

  window.webContents.session.webRequest.onHeadersReceived(
    (details, callback) => {
      callback({
        responseHeaders: {
          ...details.responseHeaders,
          "Content-Security-Policy": [
            "default-src 'self' logixzen:; script-src 'self' 'unsafe-eval' 'unsafe-inline' logixzen: logixzen-addon:; style-src 'self' 'unsafe-inline' logixzen: logixzen-addon:; img-src 'self' data: logixzen: logixzen-addon:; font-src 'self' data: logixzen: logixzen-addon:; connect-src 'self' logixzen: ws://localhost:* http://localhost:*;",
          ],
        },
      });
    },
  );

  window.webContents.setWindowOpenHandler(({ url }) => {
    if (url.startsWith("https://")) {
      void shell.openExternal(url);
    }
    return { action: "deny" };
  });

  if (app.isPackaged) {
    void window.loadURL(`${APP_ORIGIN}/index.html`);
  } else {
    void loadDevServer(window);
    if (process.env.LOGIXZEN_OPEN_DEVTOOLS === "1") {
      window.webContents.openDevTools({ mode: "detach" });
    }
  }

  return window;
}

const instanceLock = app.requestSingleInstanceLock();

if (!instanceLock) {
  app.quit();
} else {
  sanitizeDevToolsPreferences();
  app.on("second-instance", () => {
    if (mainWindow === null) return;
    if (mainWindow.isMinimized()) mainWindow.restore();
    mainWindow.show();
    mainWindow.focus();
  });

  app.whenReady()
    .then(async () => {
      registerAppProtocol();
      registerAddonProtocol((id) => addonManager.getActiveVersion(id));
      registerIpcHandlers(ipcMain);
      buildApplicationMenu(navigate);
      await addonManager.initialize();
      await engineService.initialize();
      await prepareInstallState();
      createWindow();
      createTray(
        () => mainWindow,
        (path) => {
          if (mainWindow === null) {
            mainWindow = createWindow();
          }
          navigate(path);
        },
      );
      void addonManager.activateDeferredDrivers();

      app.on("activate", () => {
        if (BrowserWindow.getAllWindows().length === 0) {
          createWindow();
        }
      });
    })
    .catch((error) => {
      console.error("Failed to initialize application:", error);
    });
}

let shuttingDown = false;

app.on("before-quit", (event) => {
  if (shuttingDown) return;
  event.preventDefault();
  shuttingDown = true;
  destroyTray();
  const shutdown = engineService.stop().catch(() => undefined);
  const timeout = new Promise<void>((resolve) => {
    setTimeout(resolve, 15000);
  });
  void Promise.race([shutdown, timeout]).finally(() => app.exit(0));
});

app.on("window-all-closed", () => {
  void engineService.stop().catch(() => undefined);
  if (process.platform !== "darwin") {
    app.quit();
  }
});
