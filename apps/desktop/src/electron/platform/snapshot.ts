import { promises as fsPromises } from "node:fs";
import { dirname } from "node:path";
import os from "node:os";
import type {
  CpuArch,
  DiskSpace,
  OsFamily,
  PlatformSnapshot,
  Probe,
} from "../../shared/engines";
import { dataDir, tempDir } from "../paths";

function osFamily(): OsFamily {
  if (process.platform === "win32") return "windows";
  if (process.platform === "darwin") return "macos";
  return "other";
}

function archOf(raw: string): CpuArch {
  if (raw === "x64" || raw === "x86_64" || raw === "amd64") return "x64";
  if (raw === "arm64" || raw === "aarch64") return "arm64";
  return "other";
}

async function pathExists(target: string): Promise<boolean> {
  try {
    await fsPromises.access(target);
    return true;
  } catch {
    return false;
  }
}

async function disk(path: string): Promise<Probe<DiskSpace>> {
  try {
    let target = path;
    while (!(await pathExists(target))) {
      const parent = dirname(target);
      if (parent === target) break;
      target = parent;
    }
    const stats = await fsPromises.statfs(target);
    return {
      known: true,
      value: {
        freeBytes: stats.bavail * stats.bsize,
        totalBytes: stats.blocks * stats.bsize,
      },
    };
  } catch {
    return { known: false };
  }
}

async function buildPlatformSnapshot(): Promise<PlatformSnapshot> {
  const [dataDisk, tempDisk] = await Promise.all([
    disk(dataDir()),
    disk(tempDir()),
  ]);

  return {
    osFamily: osFamily(),
    arch: archOf(process.arch),
    nativeArch: archOf(os.machine()),
    runtime: {
      electron: process.versions.electron ?? "",
      node: process.versions.node,
      chrome: process.versions.chrome ?? "",
    },
    totalMemoryBytes: os.totalmem(),
    dataDisk,
    tempDisk,
  };
}

let cached: PlatformSnapshot | null = null;
let inFlight: Promise<PlatformSnapshot> | null = null;

export async function currentSnapshot(): Promise<PlatformSnapshot> {
  if (cached !== null) return cached;
  return refreshSnapshot();
}

export async function refreshSnapshot(): Promise<PlatformSnapshot> {
  if (inFlight !== null) return inFlight;
  inFlight = buildPlatformSnapshot()
    .then((snapshot) => {
      cached = snapshot;
      return snapshot;
    })
    .finally(() => {
      inFlight = null;
    });
  return inFlight;
}
