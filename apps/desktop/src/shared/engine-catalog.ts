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
    advancedName: "SQLite installable embedded runtime",
    publisher: "SQLite",
    method: "driver",
    purpose:
      "Lightweight serverless SQL database runtime installed on demand with zero background service.",
    dialect: "sqlite",
    license: "Public domain",
    pin: "1.0.0",
    sourceUrl: "https://www.sqlite.org/",
    verification: "Run SELECT sqlite_version() via installed SQLite runtime.",
    platforms: MULTI_ARCH_PLATFORMS,
    sizes: {
      "windows-x64": { downloadBytes: 881, installedBytes: 1 * MIB },
      "windows-arm64": { downloadBytes: 881, installedBytes: 1 * MIB },
      "macos-x64": { downloadBytes: 881, installedBytes: 1 * MIB },
      "macos-arm64": { downloadBytes: 881, installedBytes: 1 * MIB },
    },
    minDiskBytes: 1 * MIB,
    elevation: "never",
    restart: "never",
    recommended: false,
    capabilities: {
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
    platforms: ["windows-x64"],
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

function memoryCheck(
  entry: EngineCatalogEntry,
  snapshot: PlatformSnapshot,
): RequirementCheck | null {
  if (entry.minMemoryBytes === undefined) return null;
  if (snapshot.totalMemoryBytes < entry.minMemoryBytes) {
    return { kind: "memory", status: "unmet" };
  }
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
    (platform !== null ? entry.sizes[platform]?.installedBytes : undefined) ??
    entry.minDiskBytes;
  if (required === undefined) return null;
  if (!snapshot.dataDisk.known) {
    return { kind: "disk", status: "unknown" };
  }
  return {
    kind: "disk",
    status: snapshot.dataDisk.value.freeBytes >= required ? "met" : "unmet",
  };
}

const CHECK_ORDER: RequirementKind[] = [
  "platform",
  "memory",
  "disk",
];

export function resolveEngineOffers(snapshot: PlatformSnapshot): EngineOffer[] {
  const platform = platformOf(snapshot);
  return ENGINE_CATALOG.map((entry) => {
    const checks = [
      platformCheck(entry, platform),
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
