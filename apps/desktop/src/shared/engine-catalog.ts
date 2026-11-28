import type {
  CatalogPlatform,
  EngineCatalogEntry,
  EngineOffer,
  PlatformSnapshot,
  RequirementCheck,
  RequirementKind,
} from "./engines";

export const LOCALDB_INSTANCE = "LogixZenPractice";

const MIB = 1024 * 1024;
const GIB = 1024 * MIB;

const MULTI_ARCH_PLATFORMS: CatalogPlatform[] = [
  "windows-x64",
  "windows-arm64",
  "macos-x64",
  "macos-arm64",
];

export const ENGINE_CATALOG: EngineCatalogEntry[] = [
  {
    id: "sqlite",
    engine: "sqlite",
    displayName: "SQLite",
    advancedName: "SQLite in-process embedded database",
    publisher: "SQLite",
    method: "bundled",
    purpose:
      "Lightweight embedded SQL database with zero external download and zero background service.",
    dialect: "sqlite",
    license: "Public domain",
    pin: "bundled",
    sourceUrl: "https://www.sqlite.org/",
    verification: "Run SELECT sqlite_version() via in-process SQLite.",
    platforms: MULTI_ARCH_PLATFORMS,
    sizes: {},
    elevation: "never",
    restart: "never",
    recommended: true,
    capabilities: {
      startStop: false,
      backup: true,
      portConfig: false,
      introspection: true,
      multipleInstances: true,
    },
  },
  {
    id: "postgres",
    engine: "postgres",
    displayName: "PostgreSQL",
    advancedName: "PostgreSQL 18 server binaries",
    publisher: "PostgreSQL Global Development Group",
    method: "native",
    purpose:
      "Advanced open-source relational database running locally on loopback.",
    dialect: "postgres",
    license: "PostgreSQL License",
    pin: "18.7.0",
    sourceUrl: "https://github.com/theseus-rs/postgresql-binaries",
    verification: "Run SELECT version() over loopback connection.",
    platforms: MULTI_ARCH_PLATFORMS,
    sizes: {
      "windows-x64": { downloadBytes: 49797717, installedBytes: 150 * MIB },
      "macos-arm64": { downloadBytes: 88965986, installedBytes: 240 * MIB },
      "macos-x64": { downloadBytes: 92187545, installedBytes: 250 * MIB },
    },
    minMemoryBytes: 256 * MIB,
    recommendedMemoryBytes: 512 * MIB,
    minDiskBytes: 1 * GIB,
    elevation: "never",
    restart: "never",
    recommended: false,
    capabilities: {
      startStop: true,
      backup: true,
      portConfig: true,
      introspection: true,
      multipleInstances: true,
    },
  },
  {
    id: "mysql",
    engine: "mysql",
    displayName: "MySQL",
    advancedName: "MySQL 8.4 LTS server",
    publisher: "Oracle",
    method: "native",
    purpose:
      "Popular open-source relational database running locally on loopback.",
    dialect: "mysql",
    license: "GPLv2 with FOSS Exception",
    pin: "8.4.3",
    sourceUrl: "https://cdn.mysql.com/archives/mysql-8.4/",
    verification: "Run SELECT version() over loopback connection.",
    platforms: ["windows-x64", "macos-arm64", "macos-x64"],
    sizes: {
      "windows-x64": { downloadBytes: 259751071, installedBytes: 800 * MIB },
      "macos-arm64": { downloadBytes: 164352132, installedBytes: 600 * MIB },
      "macos-x64": { downloadBytes: 168667303, installedBytes: 600 * MIB },
    },
    minMemoryBytes: 512 * MIB,
    recommendedMemoryBytes: 1 * GIB,
    minDiskBytes: 2 * GIB,
    elevation: "never",
    restart: "never",
    recommended: false,
    capabilities: {
      startStop: true,
      backup: true,
      portConfig: true,
      introspection: true,
      multipleInstances: true,
    },
  },
  {
    id: "sqlserver",
    engine: "sqlserver",
    displayName: "Microsoft SQL Server",
    advancedName: "SQL Server LocalDB / Express instance",
    publisher: "Microsoft",
    method: "native-windows",
    purpose:
      "Full Transact-SQL engine with CTEs, window functions, and procedures.",
    dialect: "tsql",
    license: "Microsoft SQL Server Express License",
    pin: "2022",
    sourceUrl: "https://www.microsoft.com/sql-server",
    verification: "Run SELECT @@VERSION over instance connection.",
    platforms: ["windows-x64", "windows-arm64"],
    sizes: {
      "windows-x64": { downloadBytes: 63508480, installedBytes: 500 * MIB },
    },
    minMemoryBytes: 512 * MIB,
    recommendedMemoryBytes: 1 * GIB,
    minDiskBytes: 2 * GIB,
    elevation: "required",
    restart: "never",
    recommended: false,
    capabilities: {
      startStop: true,
      backup: true,
      portConfig: false,
      introspection: true,
      multipleInstances: true,
    },
  },
];

export function platformOf(snapshot: PlatformSnapshot): CatalogPlatform | null {
  const arch = snapshot.nativeArch;
  if (arch === "other") return null;
  if (snapshot.osFamily === "windows")
    return arch === "x64" ? "windows-x64" : "windows-arm64";
  if (snapshot.osFamily === "macos")
    return arch === "x64" ? "macos-x64" : "macos-arm64";
  return null;
}

export function versionAtLeast(actual: string, minimum: string): boolean {
  const left = actual.split(".").map(Number);
  const right = minimum.split(".").map(Number);
  for (let index = 0; index < Math.max(left.length, right.length); index += 1) {
    const a = left[index] ?? 0;
    const b = right[index] ?? 0;
    if (a !== b) return a > b;
  }
  return true;
}

function platformCheck(
  entry: EngineCatalogEntry,
  platform: CatalogPlatform | null,
): RequirementCheck {
  if (platform === null) return { kind: "platform", status: "unknown" };
  return {
    kind: "platform",
    status: entry.platforms.includes(platform) ? "met" : "unmet",
  };
}

function osVersionCheck(
  entry: EngineCatalogEntry,
  snapshot: PlatformSnapshot,
): RequirementCheck | null {
  if (entry.minWindowsBuild === undefined) return null;
  if (snapshot.osFamily !== "windows" || snapshot.osBuild.length === 0) {
    return { kind: "os-version", status: "unknown" };
  }
  const build = Number(snapshot.osBuild);
  if (Number.isNaN(build)) return { kind: "os-version", status: "unknown" };
  return {
    kind: "os-version",
    status: build >= entry.minWindowsBuild ? "met" : "unmet",
  };
}

function memoryCheck(
  entry: EngineCatalogEntry,
  snapshot: PlatformSnapshot,
): RequirementCheck | null {
  if (entry.minMemoryBytes === undefined) return null;
  if (snapshot.totalMemoryBytes < entry.minMemoryBytes)
    return { kind: "memory", status: "unmet" };
  if (
    entry.recommendedMemoryBytes !== undefined &&
    snapshot.totalMemoryBytes < entry.recommendedMemoryBytes
  ) {
    return { kind: "memory", status: "warn" };
  }
  return { kind: "memory", status: "met" };
}

function diskCheck(
  entry: EngineCatalogEntry,
  snapshot: PlatformSnapshot,
  platform: CatalogPlatform | null,
): RequirementCheck | null {
  const required =
    entry.minDiskBytes ??
    (platform === null ? undefined : entry.sizes[platform]?.downloadBytes);
  if (required === undefined) return null;
  if (!snapshot.dataDisk.known || !snapshot.tempDisk.known) {
    return { kind: "disk", status: "warn" };
  }
  const enough =
    snapshot.dataDisk.value.freeBytes >= required &&
    snapshot.tempDisk.value.freeBytes >= required;
  return { kind: "disk", status: enough ? "met" : "unmet" };
}

const CHECK_ORDER: RequirementKind[] = [
  "platform",
  "os-version",
  "memory",
  "disk",
];

export function resolveEngineOffers(snapshot: PlatformSnapshot): EngineOffer[] {
  const platform = platformOf(snapshot);
  return ENGINE_CATALOG.map((entry) => {
    const checks = [
      platformCheck(entry, platform),
      osVersionCheck(entry, snapshot),
      memoryCheck(entry, snapshot),
      diskCheck(entry, snapshot, platform),
    ]
      .filter((check): check is RequirementCheck => check !== null)
      .sort(
        (left, right) =>
          CHECK_ORDER.indexOf(left.kind) - CHECK_ORDER.indexOf(right.kind),
      );
    const platformResult = checks.find((c) => c.kind === "platform");
    return {
      entry,
      checks,
      visible: platformResult?.status === "met",
    };
  });
}
