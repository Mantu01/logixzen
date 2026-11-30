import { mkdirSync } from "node:fs";
import { dirname } from "node:path";
import type { InstallStateLoad } from "../../shared/engines";
import { ENGINE_CATALOG } from "../../shared/engine-catalog";
import {
  backupsDir,
  logsDir,
  stagingDir,
  stateFile,
} from "../paths";
import { secretStorageAvailable } from "../secrets";
import { jobManager } from "../service/jobs";
import { loadInstallState, mutateInstallState } from "./store";

export async function prepareInstallState(): Promise<InstallStateLoad> {
  for (const directory of [backupsDir(), stagingDir(), logsDir()]) {
    mkdirSync(directory, { recursive: true, mode: 0o700 });
  }
  mkdirSync(dirname(stateFile()), { recursive: true, mode: 0o700 });

  const known = new Set(ENGINE_CATALOG.map((item) => item.id));
  await mutateInstallState((state) => {
    state.installations = state.installations.filter((item) =>
      known.has(item.optionId),
    );
    if (
      state.activeOptionId !== undefined &&
      !state.installations.some((item) => item.optionId === state.activeOptionId)
    ) {
      state.activeOptionId = state.installations[0]?.optionId;
    }
    for (const item of state.installations) {
      if (item.optionId === state.activeOptionId) {
        if (item.status === "stopped" || item.status === "installed") {
          item.status = "ready";
        }
      } else if (
        item.status === "ready" ||
        item.status === "installed" ||
        item.status === "activating" ||
        item.status === "verifying"
      ) {
        item.status = "stopped";
      }
    }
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
