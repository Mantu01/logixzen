import { spawnSync } from "node:child_process";
import { existsSync, readdirSync, statfsSync, statSync } from "node:fs";
import { dirname, join } from "node:path";
import os from "node:os";
import type {
  CpuArch,
  DetectedInstallation,
  DetectedService,
  DiskSpace,
  LocalDbInstance,
  OsFamily,
  PlatformSnapshot,
  Probe,
} from "../../shared/engines";
import { LOCALDB_INSTANCE } from "../../shared/engine-catalog";
import { dataDir, sqliteDatabasesDir, tempDir } from "../paths";

const PROBE_TIMEOUT_MS = 2000;

interface CommandResult {
  ok: boolean;
  missing: boolean;
  output: string;
}

function isMissingBinary(error: NodeJS.ErrnoException | undefined): boolean {
  return error?.code === "ENOENT";
}

function run(command: string, args: string[]): CommandResult {
  const result = spawnSync(command, args, {
    encoding: "utf8",
    timeout: PROBE_TIMEOUT_MS,
    windowsHide: true,
  });
  return {
    ok: result.status === 0,
    missing: isMissingBinary(result.error),
    output: `${result.stdout ?? ""}${result.stderr ?? ""}`.replace(
      /\u0000/g,
      "",
    ),
  };
}

function attempt<T>(probe: () => T): Probe<T> {
  try {
    return { known: true, value: probe() };
  } catch {
    return { known: false };
  }
}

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

function nativeArch(): CpuArch {
  return archOf(os.machine());
}

function disk(path: string): Probe<DiskSpace> {
  return attempt(() => {
    let target = path;
    while (!existsSync(target)) {
      const parent = dirname(target);
      if (parent === target) break;
      target = parent;
    }
    const stats = statfsSync(target);
    return {
      freeBytes: stats.bavail * stats.bsize,
      totalBytes: stats.blocks * stats.bsize,
    };
  });
}

function describeOs(): {
  osName: string;
  osVersion: string;
  osBuild: string;
  kernelVersion: string;
} {
  const kernelVersion = os.release();
  if (process.platform === "win32") {
    const parts = kernelVersion.split(".");
    const build = parts[2] ?? "";
    const buildNumber = Number(build);
    const osName =
      buildNumber >= 22000
        ? "Windows 11"
        : buildNumber >= 10240
          ? "Windows 10"
          : "Windows";
    return {
      osName,
      osVersion: parts.slice(0, 2).join("."),
      osBuild: build,
      kernelVersion,
    };
  }
  const build = run("sw_vers", ["-buildVersion"]);
  return {
    osName: process.platform === "darwin" ? "macOS" : process.platform,
    osVersion:
      typeof process.getSystemVersion === "function"
        ? process.getSystemVersion()
        : "",
    osBuild: build.ok ? build.output.trim() : "",
    kernelVersion,
  };
}

function elevation(family: OsFamily): Probe<boolean> {
  if (family === "windows") {
    if (run("net", ["session"]).ok) return { known: true, value: true };
    const uac = run("reg", [
      "query",
      "HKLM\\SOFTWARE\\Microsoft\\Windows\\CurrentVersion\\Policies\\System",
      "/v",
      "EnableLUA",
    ]);
    if (!uac.ok) return { known: false };
    return { known: true, value: /0x1\b/i.test(uac.output) };
  }
  if (family === "macos") return { known: true, value: true };
  return { known: false };
}

function readServices(): DetectedService[] {
  const result = run("sc.exe", ["query"]);
  if (!result.ok) throw new Error("service query failed");
  const services: DetectedService[] = [];
  let name: string | null = null;
  for (const line of result.output.split(/\r?\n/)) {
    const trimline = line.trim();
    const nameMatch = /^SERVICE_NAME:\s*(\S+)/.exec(trimline);
    if (nameMatch !== null) {
      name = nameMatch[1] ?? null;
      continue;
    }
    const stateMatch = /^STATE\s*:\s*\d+\s+(\S+)/.exec(trimline);
    if (stateMatch !== null && name !== null) {
      services.push({ name, running: stateMatch[1] === "RUNNING" });
      name = null;
    }
  }
  return services.sort((left, right) => left.name.localeCompare(right.name));
}

function readSqlServerProducts(): string[] {
  const roots = [
    "HKLM\\SOFTWARE\\Microsoft\\Windows\\CurrentVersion\\Uninstall",
    "HKLM\\SOFTWARE\\WOW6432Node\\Microsoft\\Windows\\CurrentVersion\\Uninstall",
  ];
  const products = new Set<string>();
  for (const root of roots) {
    const result = run("reg", ["query", root, "/s", "/v", "DisplayName"]);
    if (!result.ok) continue;
    for (const line of result.output.split(/\r?\n/)) {
      const match = /DisplayName\s+REG_SZ\s+(.+)$/.exec(line.trim());
      const name = match?.[1]?.trim() ?? "";
      if (/express/i.test(name)) products.add(name);
    }
  }
  return [...products].sort();
}

function detectSqlite(): DetectedInstallation {
  const dir = sqliteDatabasesDir();
  return {
    engine: "sqlite",
    practiceFileBytes: attempt(() => {
      if (!existsSync(dir)) return 0;
      let total = 0;
      for (const name of readdirSync(dir)) {
        if (/\.db(-wal|-shm)?$/i.test(name)) {
          total += statSync(join(dir, name)).size;
        }
      }
      return total;
    }),
  };
}

function detectLocalDb(): DetectedInstallation | null {
  const utility = run("sqllocaldb", ["info"]);
  if (utility.missing) return null;
  const info = run("sqllocaldb", ["info", LOCALDB_INSTANCE]);
  const version = /Version:\s*([\d.]+)/i.exec(info.output);
  const instance: Probe<LocalDbInstance | null> = info.missing
    ? { known: false }
    : version === null
      ? { known: true, value: null }
      : {
          known: true,
          value: { name: LOCALDB_INSTANCE, version: version[1] ?? "" },
        };
  return {
    engine: "mssql-localdb",
    utility: { known: true, value: "sqllocaldb" },
    instance,
  };
}

function detectExpressWindows(): DetectedInstallation | null {
  const services = readServices().filter((service) =>
    /^MSSQL/i.test(service.name),
  );
  const products = readSqlServerProducts();
  if (services.length === 0 && products.length === 0) return null;
  return { engine: "mssql-express", services, products, packages: [] };
}

function detectExisting(family: OsFamily): DetectedInstallation[] {
  const found: DetectedInstallation[] = [detectSqlite()];
  const add = (probe: () => DetectedInstallation | null): void => {
    try {
      const item = probe();
      if (item !== null) found.push(item);
    } catch {
      return;
    }
  };

  if (family === "windows") {
    add(detectLocalDb);
    add(detectExpressWindows);
  }
  return found.sort((left, right) => left.engine.localeCompare(right.engine));
}

function buildPlatformSnapshot(): PlatformSnapshot {
  const family = osFamily();
  const dataD = disk(dataDir());
  const tempD = disk(tempDir());
  const memTotal = os.totalmem();

  return {
    osFamily: family,
    ...describeOs(),
    arch: archOf(process.arch),
    nativeArch: nativeArch(),
    runtime: {
      electron: process.versions.electron ?? "",
      node: process.versions.node,
      chrome: process.versions.chrome ?? "",
    },
    totalMemoryBytes: memTotal,
    availableMemoryBytes: os.freemem(),
    dataDisk: dataD,
    tempDisk: tempD,
    elevationAvailable: elevation(family),
    existing: detectExisting(family),
  };
}

let cached: PlatformSnapshot | null = null;

export function currentSnapshot(): PlatformSnapshot {
  if (cached === null) cached = buildPlatformSnapshot();
  return cached;
}

export function refreshSnapshot(): PlatformSnapshot {
  cached = buildPlatformSnapshot();
  return cached;
}
