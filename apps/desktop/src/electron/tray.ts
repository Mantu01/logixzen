import { BrowserWindow, Menu, Tray, app, nativeImage } from "electron";
import { join } from "node:path";

let tray: Tray | null = null;

function focusMainWindow(getWindow: () => BrowserWindow | null): void {
  const window = getWindow();
  if (window === null || window.isDestroyed()) return;
  if (window.isMinimized()) window.restore();
  if (!window.isVisible()) window.show();
  window.focus();
}

function loadTrayIcon(): Electron.NativeImage {
  const filename =
    process.platform === "win32"
      ? "tray.ico"
      : process.platform === "darwin"
        ? "trayTemplate.png"
        : "tray.png";
  const image = nativeImage.createFromPath(join(__dirname, "../../", filename));
  if (image.isEmpty()) return nativeImage.createEmpty();
  if (process.platform === "darwin") {
    image.setTemplateImage(true);
  }
  return image;
}

export function createTray(
  getWindow: () => BrowserWindow | null,
  onNavigate: (path: string) => void,
): void {
  tray = new Tray(loadTrayIcon());
  tray.setToolTip("LogixZen — Local SQL Workbench");

  if (process.platform !== "darwin") {
    tray.on("click", () => focusMainWindow(getWindow));
  }
  tray.on("double-click", () => focusMainWindow(getWindow));

  const openRoute = (path: string): void => {
    focusMainWindow(getWindow);
    onNavigate(path);
  };

  tray.setContextMenu(
    Menu.buildFromTemplate([
      { label: "Show LogixZen", click: () => focusMainWindow(getWindow) },
      { type: "separator" },
      { label: "SQL Editor", click: () => openRoute("/playground") },
      { label: "Databases", click: () => openRoute("/databases") },
      { label: "Practice", click: () => openRoute("/learn") },
      { label: "Notebook", click: () => openRoute("/notes") },
      { label: "Engines", click: () => openRoute("/engines") },
      { label: "Settings", click: () => openRoute("/settings") },
      { type: "separator" },
      { label: "Quit LogixZen", click: () => app.quit() },
    ]),
  );
}

export function destroyTray(): void {
  if (tray !== null) {
    tray.destroy();
    tray = null;
  }
}
