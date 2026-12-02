import { execFileSync } from "node:child_process";
import os from "node:os";
import { ENGINE_CATALOG } from "../../shared/engine-catalog";
import type {
  CatalogPlatform,
  EngineCatalogEntry,
  EngineDialect,
  EngineOptionId,
} from "../../shared/engines";

export type EngineKind = "embedded" | "server";
type MemoryProfile = "low" | "normal";

export interface EngineArtifact {
  url: string;
  name?: string;
  sha256?: string;
  size: number;
  format: "zip" | "tar.gz" | "msi";
}

interface PackageSourceSpec {
  kind: EngineKind;
  artifacts: Partial<Record<CatalogPlatform, EngineArtifact>>;
  companions?: EngineArtifact[];
}

export interface EnginePackage extends PackageSourceSpec {
  id: EngineOptionId;
  name: string;
  dialect: EngineDialect;
  version: string;
}

const CATALOG_BY_ID = new Map<string, EngineCatalogEntry>(
  ENGINE_CATALOG.map((entry) => [entry.id, entry]),
);

const POSTGRES = CATALOG_BY_ID.get("postgres")!.pin;
const MYSQL = CATALOG_BY_ID.get("mysql")!.pin;

const PACKAGE_SOURCES: Record<EngineOptionId, PackageSourceSpec> = {
  sqlite: {
    kind: "embedded",
    artifacts: {},
  },
  postgres: {
    kind: "server",
    artifacts: {
      "windows-x64": {
        url: `https://github.com/theseus-rs/postgresql-binaries/releases/download/${POSTGRES}/postgresql-${POSTGRES}-x86_64-pc-windows-msvc.zip`,
        sha256:
          "64948bd862b2f9c253067d3476e971b8b31291376fb004c5c7d5d016509401f7",
        size: 49797717,
        format: "zip",
      },
      "macos-arm64": {
        url: `https://github.com/theseus-rs/postgresql-binaries/releases/download/${POSTGRES}/postgresql-${POSTGRES}-aarch64-apple-darwin.tar.gz`,
        size: 88965986,
        format: "tar.gz",
      },
      "macos-x64": {
        url: `https://github.com/theseus-rs/postgresql-binaries/releases/download/${POSTGRES}/postgresql-${POSTGRES}-x86_64-apple-darwin.tar.gz`,
        size: 92187545,
        format: "tar.gz",
      },
    },
  },
  mysql: {
    kind: "server",
    artifacts: {
      "windows-x64": {
        url: `https://cdn.mysql.com/archives/mysql-8.4/mysql-${MYSQL}-winx64.zip`,
        sha256:
          "e401d0420486d91bd14eda7b6b449498007863ca340991e529adff4787352e7e",
        size: 259751071,
        format: "zip",
      },
      "macos-arm64": {
        url: `https://cdn.mysql.com/archives/mysql-8.4/mysql-${MYSQL}-macos14-arm64.tar.gz`,
        size: 164352132,
        format: "tar.gz",
      },
      "macos-x64": {
        url: `https://cdn.mysql.com/archives/mysql-8.4/mysql-${MYSQL}-macos14-x86_64.tar.gz`,
        size: 168667303,
        format: "tar.gz",
      },
    },
  },
  sqlserver: {
    kind: "server",
    artifacts: {
      "windows-x64": {
        url: "https://download.microsoft.com/download/3/8/d/38de7036-2433-4207-8eae-06e247e17b25/SqlLocalDB.msi",
        size: 63508480,
        format: "msi",
      },
    },
    companions: [
      {
        url: "https://go.microsoft.com/fwlink/?linkid=2249004",
        name: "msodbcsql18.msi",
        size: 4677632,
        format: "msi",
      },
    ],
  },
};

const PACKAGES: Partial<Record<EngineOptionId, EnginePackage>> = {};
for (const entry of ENGINE_CATALOG) {
  const source = PACKAGE_SOURCES[entry.id];
  PACKAGES[entry.id] = {
    id: entry.id,
    name: entry.displayName,
    kind: source.kind,
    dialect: entry.dialect,
    version: entry.pin,
    artifacts: source.artifacts,
    companions: source.companions,
  };
}

export function getCatalogEntry(
  id: EngineOptionId,
): EngineCatalogEntry | undefined {
  return CATALOG_BY_ID.get(id);
}

export function getPackage(id: EngineOptionId): EnginePackage | undefined {
  return PACKAGES[id];
}

let cachedCpuArch: "x64" | "arm64" | null = null;

function getRealCpuArch(): "x64" | "arm64" {
  if (cachedCpuArch !== null) return cachedCpuArch;
  if (process.platform === "win32") {
    const native = process.env.PROCESSOR_ARCHITEW6432 || process.arch;
    cachedCpuArch = native.toLowerCase() === "arm64" ? "arm64" : "x64";
    return cachedCpuArch;
  }
  if (process.platform === "darwin") {
    try {
      const translated = execFileSync(
        "sysctl",
        ["-in", "sysctl.proc_translated"],
        { encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] },
      ).trim();
      if (translated === "1") {
        cachedCpuArch = "arm64";
        return cachedCpuArch;
      }
    } catch {}
    try {
      const brand = execFileSync("sysctl", ["-n", "machdep.cpu.brand_string"], {
        encoding: "utf8",
        stdio: ["ignore", "pipe", "ignore"],
      }).trim();
      if (/Apple/i.test(brand)) {
        cachedCpuArch = "arm64";
        return cachedCpuArch;
      }
    } catch {}
  }
  cachedCpuArch = process.arch === "arm64" ? "arm64" : "x64";
  return cachedCpuArch;
}

function platformKey(): CatalogPlatform {
  const osKey = process.platform === "win32" ? "windows" : "macos";
  return `${osKey}-${getRealCpuArch()}` as CatalogPlatform;
}

export function artifactFor(
  id: EngineOptionId,
): { artifact: EngineArtifact; platform: CatalogPlatform } | null {
  const platform = platformKey();
  const artifact = PACKAGES[id]?.artifacts[platform];
  return artifact ? { artifact, platform } : null;
}

export function memoryProfile(): MemoryProfile {
  return os.totalmem() >= 8 * 1024 * 1024 * 1024 ? "normal" : "low";
}
