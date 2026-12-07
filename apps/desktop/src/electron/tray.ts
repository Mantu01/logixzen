import { BrowserWindow, Menu, Tray, app, nativeImage } from "electron";
import { join } from "node:path";

let tray: Tray | null = null;

function focusMainWindow(getWindow: () => BrowserWindow | null): void {
  const window = getWindow();
  if (window === null || window.isDestroyed()) return;
  if (window.isMinimized()) window.restore();
  window.show();
  window.focus();
}

export function createTray(
  getWindow: () => BrowserWindow | null,
  onNavigate: (path: string) => void,
): void {
  const iconPath = join(__dirname, "../../logo.png");
  const image = nativeImage.createFromPath(iconPath);
  tray = new Tray(
    image.isEmpty()
      ? nativeImage.createEmpty()
      : image.resize({ width: 16, height: 16 }),
  );

  tray.setToolTip("LogixZen — Local SQL Workbench");
  tray.on("double-click", () => focusMainWindow(getWindow));

  const openRoute = (path: string): void => {
    focusMainWindow(getWindow);
    onNavigate(path);
  };

  tray.setContextMenu(
    Menu.buildFromTemplate([
      { label: "Show LogixZen", click: () => focusMainWindow(getWindow) },
      { label: "Editor", click: () => openRoute("/playground") },
      { label: "Practice", click: () => openRoute("/learn") },
      { label: "Settings", click: () => openRoute("/settings") },
      { type: "separator" },
      { label: "Quit", click: () => app.quit() },
    ]),
  );
}

export function destroyTray(): void {
  if (tray !== null) {
    tray.destroy();
    tray = null;
  }
}
