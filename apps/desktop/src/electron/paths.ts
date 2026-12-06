import { app } from "electron";
import os from "node:os";
import { join } from "node:path";

function userDataPath(): string {
  if (app && typeof app.getPath === "function") {
    try {
      const userData = app.getPath("userData");
      if (userData) {
        return userData;
      }
    } catch {}
    throw new Error("Electron userData path is unavailable.");
  }
  return join(os.tmpdir(), "logixzen-test-data");
}

function runtimeTempPath(): string {
  if (app && typeof app.getPath === "function") {
    try {
      return app.getPath("temp");
    } catch {}
  }
  return os.tmpdir();
}

export function dataDir(): string {
  return join(userDataPath(), "data");
}

export function appDbFile(): string {
  return join(dataDir(), "app.db");
}

export function sqliteDatabasesDir(): string {
  return join(dataDir(), "sqlite");
}

export function logsDir(): string {
  return join(dataDir(), "logs");
}

export function tempDir(): string {
  return runtimeTempPath();
}

export function stateFile(): string {
  return join(dataDir(), "state", "installations.json");
}

export function stateBackupFile(): string {
  return `${stateFile()}.bak`;
}

export function legacyStorageFile(): string {
  return join(userDataPath(), "storage.json");
}

export function legacySecretsFile(): string {
  return join(userDataPath(), "secrets.json");
}
