import { BrowserWindow, app, ipcMain, net, protocol, shell } from "electron";
import { existsSync, readFileSync, statSync, writeFileSync } from "node:fs";
import http from "node:http";
import { join, resolve, sep } from "node:path";
import { pathToFileURL } from "node:url";
import { registerIpcHandlers } from "./ipc";
import { buildApplicationMenu } from "./menu";
import { prepareInstallState } from "./state/startup";
import { closeAppDb, getAppDb } from "./app-db";
import { createTray, destroyTray } from "./tray";
import { engineService } from "./engine/service";
import { delay } from "./engine/util";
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

function resolveExportFile(pathname: string): string {
  let decoded = pathname;
  try {
    decoded = decodeURIComponent(pathname);
  } catch {}
  const exportRoot = resolve(EXPORT_DIR);
  const relative = decoded.startsWith("/") ? decoded.slice(1) : decoded;
  const candidates = [
    relative,
    `${relative}.html`,
    join(relative, "index.html"),
  ];

  for (const candidate of candidates) {
    const file = resolve(exportRoot, candidate);
    if (file !== exportRoot && !file.startsWith(`${exportRoot}${sep}`)) {
      continue;
    }
    if (existsSync(file) && statSync(file).isFile()) {
      return file;
    }
  }

  return join(exportRoot, "index.html");
}

function registerAppProtocol(): void {
  protocol.handle(APP_SCHEME, (request) => {
    let pathname = "/";
    try {
      pathname = new URL(request.url).pathname;
    } catch {}
    return net.fetch(pathToFileURL(resolveExportFile(pathname)).toString());
  });
}

let pendingRoute: string | null = null;

function dispatchNavigate(window: BrowserWindow, path: string): void {
  if (window.isDestroyed()) return;
  if (app.isPackaged || window.webContents.getURL().startsWith(DEV_SERVER_URL)) {
    window.webContents.send("navigate", path);
  } else {
    void window.loadURL(`${DEV_SERVER_URL}${path}`);
  }
}

function navigate(path: string): void {
  const window = mainWindow;
  if (window === null || window.isDestroyed()) {
    return;
  }
  if (window.isMinimized()) window.restore();
  window.show();
  window.focus();
  if (window.webContents.isLoadingMainFrame()) {
    pendingRoute = path;
    return;
  }
  dispatchNavigate(window, path);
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
    icon: join(__dirname, "../../logo.png"),
    title: "LogixZen",
    webPreferences: {
      preload: join(__dirname, "preload.js"),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
    },
  });

  window.webContents.on("did-finish-load", () => {
    if (pendingRoute !== null) {
      const next = pendingRoute;
      pendingRoute = null;
      dispatchNavigate(window, next);
    }
  });

  window.webContents.on("did-fail-load", (_event, errorCode, errorDescription, validatedURL) => {
    if (errorCode === -3 || window.isDestroyed()) return;
    if (app.isPackaged && validatedURL !== `${APP_ORIGIN}/index.html`) {
      void window.loadURL(`${APP_ORIGIN}/index.html`);
      return;
    }
    const html = `<body style="margin:0;background:#0d1117;color:#e6edf3;font-family:system-ui,sans-serif;display:flex;align-items:center;justify-content:center;height:100vh;"><div style="max-width:440px;border:1px solid #30363d;padding:20px;background:#161b22"><h2 style="margin:0 0 8px;font-size:15px;">Unable to load view</h2><p style="margin:0;font-size:13px;color:#8b949e;">${errorDescription} (${errorCode})</p></div></body>`;
    void window.loadURL(`data:text/html;charset=utf-8,${encodeURIComponent(html)}`);
  });

  window.webContents.setBackgroundThrottling(true);
  mainWindow = window;

  window.once("ready-to-show", () => {
    window.show();
  });

  window.on("focus", () => {
    app.dock?.setBadge("");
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
  if (!app.isPackaged) {
    sanitizeDevToolsPreferences();
  }
  app.on("second-instance", () => {
    if (mainWindow === null) return;
    if (mainWindow.isMinimized()) mainWindow.restore();
    mainWindow.show();
    mainWindow.focus();
  });

  app.whenReady()
    .then(() => {
      let readyResolve!: () => void;
      const bootstrapReady = new Promise<void>((resolve) => {
        readyResolve = resolve;
      });

      registerAppProtocol();
      registerAddonProtocol((id) => addonManager.getActiveVersion(id));
      registerIpcHandlers(ipcMain, () => bootstrapReady);
      buildApplicationMenu(navigate);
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

      void (async () => {
        try {
          getAppDb();
          await prepareInstallState();
          await Promise.all([
            addonManager.initialize(),
            engineService.initialize(),
          ]);
        } catch (error) {
          console.error("Failed to initialize application:", error);
        } finally {
          readyResolve();
        }
      })();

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
  void Promise.race([shutdown, timeout]).finally(() => {
    closeAppDb();
    app.exit(0);
  });
});

app.on("window-all-closed", () => {
  if (process.platform === "darwin") {
    void engineService.stop().catch(() => undefined);
  } else {
    app.quit();
  }
});
