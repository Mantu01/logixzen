import { Menu, app, shell } from "electron";
import type { MenuItemConstructorOptions } from "electron";

const isMac = process.platform === "darwin";

export function buildApplicationMenu(navigate: (path: string) => void): void {
  const template: MenuItemConstructorOptions[] = [
    ...(isMac
      ? [
          {
            label: app.name,
            submenu: [
              { role: "about" },
              { type: "separator" },
              { role: "hide" },
              { role: "hideOthers" },
              { role: "unhide" },
              { type: "separator" },
              { role: "quit" },
            ],
          } satisfies MenuItemConstructorOptions,
        ]
      : []),
    {
      label: "File",
      submenu: [
        {
          label: "Import / Data Hub…",
          accelerator: "CmdOrCtrl+I",
          click: () => navigate("/import"),
        },
        {
          label: "Resource Library…",
          accelerator: "CmdOrCtrl+Shift+I",
          click: () => navigate("/import/resources"),
        },
        {
          label: "Settings",
          accelerator: "CmdOrCtrl+,",
          click: () => navigate("/settings"),
        },
        { type: "separator" },
        isMac ? { role: "close" } : { role: "quit" },
      ],
    },
    {
      label: "Go",
      submenu: [
        {
          label: "Editor",
          accelerator: "CmdOrCtrl+1",
          click: () => navigate("/playground"),
        },
        {
          label: "Databases",
          accelerator: "CmdOrCtrl+2",
          click: () => navigate("/databases"),
        },
        {
          label: "Schema",
          accelerator: "CmdOrCtrl+3",
          click: () => navigate("/schema"),
        },
        {
          label: "Engines",
          accelerator: "CmdOrCtrl+4",
          click: () => navigate("/engines"),
        },
        { type: "separator" },
        {
          label: "Practice",
          accelerator: "CmdOrCtrl+5",
          click: () => navigate("/learn"),
        },
        {
          label: "Notes",
          accelerator: "CmdOrCtrl+6",
          click: () => navigate("/notes"),
        },
        {
          label: "Progress",
          accelerator: "CmdOrCtrl+7",
          click: () => navigate("/progress"),
        },
        {
          label: "Data Hub",
          accelerator: "CmdOrCtrl+8",
          click: () => navigate("/import"),
        },
      ],
    },
    {
      label: "Edit",
      submenu: [
        { role: "undo" },
        { role: "redo" },
        { type: "separator" },
        { role: "cut" },
        { role: "copy" },
        { role: "paste" },
        { role: "selectAll" },
      ],
    },
    {
      label: "View",
      submenu: [
        { role: "reload" },
        { role: "forceReload" },
        { role: "toggleDevTools" },
        { type: "separator" },
        { role: "resetZoom" },
        { role: "zoomIn" },
        { role: "zoomOut" },
        { type: "separator" },
        { role: "togglefullscreen" },
      ],
    },
    {
      label: "Help",
      submenu: [
        {
          label: "LogixZen Website",
          click: () => void shell.openExternal("https://github.com/Mantu01/logixzen"),
        },
      ],
    },
  ];

  Menu.setApplicationMenu(Menu.buildFromTemplate(template));
}
