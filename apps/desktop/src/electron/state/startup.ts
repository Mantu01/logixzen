import { mkdirSync } from "node:fs";
import type { InstallStateLoad, InstallationRecord } from "../../shared/engines";
import { ENGINE_CATALOG } from "../../shared/engine-catalog";
import { logsDir, sqliteDatabasesDir } from "../paths";
import { secretStorageAvailable } from "../secrets";
import { jobManager } from "../service/jobs";
import {
  loadInstallState,
  mutateInstallState,
  reconcileActiveStatuses,
} from "./store";

function createBundledSqliteRecord(isActive: boolean): InstallationRecord {
  const entry = ENGINE_CATALOG.find((item) => item.id === "sqlite")!;
  const now = new Date().toISOString();
  return {
    optionId: "sqlite",
    engine: "sqlite",
    method: "bundled",
    variant: {
      displayName: entry.displayName,
      publisher: entry.publisher,
      purpose: entry.purpose,
      technicalName: entry.advancedName,
      dialect: entry.dialect,
    },
    status: isActive ? "ready" : "stopped",
    installedVersion: entry.pin,
    dataLocation: sqliteDatabasesDir(),
    createdAt: now,
    updatedAt: now,
  };
}

export async function prepareInstallState(): Promise<InstallStateLoad> {
  mkdirSync(logsDir(), { recursive: true, mode: 0o700 });
  mkdirSync(sqliteDatabasesDir(), { recursive: true, mode: 0o700 });

  const known = new Set(ENGINE_CATALOG.map((item) => item.id));
  await mutateInstallState((state) => {
    state.installations = state.installations.filter((item) =>
      known.has(item.optionId),
    );
    const bundledEntry = ENGINE_CATALOG.find((item) => item.id === "sqlite");
    const existingSqlite = state.installations.find(
      (item) => item.optionId === "sqlite",
    );
    if (!existingSqlite && bundledEntry) {
      const makeActive = state.activeOptionId === undefined;
      state.installations.unshift(createBundledSqliteRecord(makeActive));
    } else if (existingSqlite && bundledEntry) {
      existingSqlite.method = "bundled";
      existingSqlite.dataLocation = sqliteDatabasesDir();
      existingSqlite.variant = {
        displayName: bundledEntry.displayName,
        publisher: bundledEntry.publisher,
        purpose: bundledEntry.purpose,
        technicalName: bundledEntry.advancedName,
        dialect: bundledEntry.dialect,
      };
    }

    if (
      state.activeOptionId === undefined ||
      !state.installations.some((item) => item.optionId === state.activeOptionId)
    ) {
      state.activeOptionId =
        state.installations.find((item) => item.optionId === "sqlite")?.optionId ??
        state.installations[0]?.optionId;
    }
    reconcileActiveStatuses(state);
  });
  const loaded = await loadInstallState();

  if (loaded.state.journal !== undefined) {
    const entry = ENGINE_CATALOG.find(
      (item) => item.id === loaded.state.journal?.optionId,
    );
    if (entry !== undefined) {
      jobManager.initializeFromJournal(loaded.state.journal, entry.engine);
    }
  }

  if (loaded.issues.length > 0) {
    console.warn(`Install state notices: ${loaded.issues.join(", ")}`);
  }

  if (!(await secretStorageAvailable())) {
    console.warn(
      "OS encryption is unavailable; database credentials cannot be stored on this machine.",
    );
  }

  return loaded;
}
