import type { Dataset } from "@logixzen/shared/content";
import { splitStatements } from "@logixzen/shared/sql-engine";
import type { TableInfo } from "@/shared/desktop-api";
import { resolveAdaptedSetupSql } from "@/shared/dialect-sql";
import type { EngineDialect, EngineOptionId } from "@/shared/engines";
import { BRIDGE_ERROR, slugify } from "@/shared/format";

export function normalizeDbKey(value: string): string {
  return value
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9_]+/g, "_")
    .replace(/^_+|_+$/g, "");
}

function unquoteSqlIdent(raw: string): string {
  const trimmed = raw.trim();
  if (
    (trimmed.startsWith('"') && trimmed.endsWith('"')) ||
    (trimmed.startsWith("`") && trimmed.endsWith("`"))
  ) {
    return trimmed.slice(1, -1).trim();
  }
  if (trimmed.startsWith("[") && trimmed.endsWith("]")) {
    return trimmed.slice(1, -1).trim();
  }
  return trimmed;
}

export function unwrapSqlScript(rawSql: string): string {
  const cleaned = rawSql.replace(/^\uFEFF/, "").trim();
  const fence = /^```(?:sql|sqlite|postgres|postgresql|mysql|tsql)?\s*\r?\n([\s\S]*?)\r?\n?```$/i.exec(
    cleaned,
  );
  return fence ? fence[1]!.trim() : cleaned;
}

const CREATE_DATABASE_RE =
  /^\s*CREATE\s+(?:DATABASE|SCHEMA)\s+(?:IF\s+NOT\s+EXISTS\s+)?("[^"]+"|`[^`]+`|\[[^\]]+\]|[A-Za-z_][A-Za-z0-9_$-]*)\s*;?\s*$/i;
const USE_DATABASE_RE =
  /^\s*(?:USE|\\c|\\connect)\s+("[^"]+"|`[^`]+`|\[[^\]]+\]|[A-Za-z_][A-Za-z0-9_$-]*)\s*;?\s*$/i;
const CREATE_TABLE_RE =
  /^\s*CREATE\s+(?:TEMP(?:ORARY)?\s+)?TABLE\s+(?:IF\s+NOT\s+EXISTS\s+)?(?:(?:"[^"]+"|`[^`]+`|\[[^\]]+\]|[A-Za-z_][A-Za-z0-9_$-]*)\s*\.\s*)?("[^"]+"|`[^`]+`|\[[^\]]+\]|[A-Za-z_][A-Za-z0-9_$-]*)/i;

export function prepareSqlScript(rawSql: string): {
  cleanSql: string;
  detectedName: string | null;
  statementCount: number;
} {
  const unwrapped = unwrapSqlScript(rawSql);
  let bannerName: string | null = null;
  for (const line of unwrapped.split(/\r?\n/).slice(0, 8)) {
    const match =
      /^--\s*[=\-]{3,}\s*([A-Za-z][A-Za-z0-9_ -]*?)\s*[=\-]{3,}\s*$/.exec(
        line.trim(),
      );
    if (match?.[1]?.trim()) {
      bannerName = match[1].trim();
      break;
    }
  }

  const parsed = splitStatements(unwrapped);
  let controlDbName: string | null = null;
  let firstTableName: string | null = null;
  let strippedControl = false;
  const kept: string[] = [];

  for (const entry of parsed) {
    const stmt = entry.sql.trim();
    if (!stmt) continue;
    const createDb = CREATE_DATABASE_RE.exec(stmt);
    if (createDb?.[1]) {
      controlDbName ??= unquoteSqlIdent(createDb[1]);
      strippedControl = true;
      continue;
    }
    const useDb = USE_DATABASE_RE.exec(stmt);
    if (useDb?.[1]) {
      controlDbName ??= unquoteSqlIdent(useDb[1]);
      strippedControl = true;
      continue;
    }
    const createTable = CREATE_TABLE_RE.exec(stmt);
    if (createTable?.[1] && !firstTableName) {
      firstTableName = unquoteSqlIdent(createTable[1]);
    }
    kept.push(stmt.endsWith(";") ? stmt : `${stmt};`);
  }

  const cleanSql = strippedControl ? kept.join("\n\n") : unwrapped;
  const detectedName = bannerName ?? controlDbName ?? firstTableName;
  return {
    cleanSql,
    detectedName,
    statementCount: kept.length,
  };
}

export function looksDialectSpecificSql(sql: string, dialect: EngineDialect): boolean {
  if (dialect === "sqlite") return false;
  if (dialect === "postgres") {
    return /\b(?:SERIAL|BIGSERIAL|SMALLSERIAL|JSONB|TIMESTAMPTZ|BYTEA|GENERATED\s+ALWAYS\s+AS\s+IDENTITY)\b|::[A-Za-z_]+/i.test(
      sql,
    );
  }
  if (dialect === "mysql") {
    return /\b(?:AUTO_INCREMENT|TINYINT|MEDIUMINT|LONGTEXT|ENGINE\s*=)\b/i.test(sql);
  }
  return /\b(?:IDENTITY\s*\(\s*\d+\s*,\s*\d+\s*\)|NVARCHAR\s*\(\s*(?:\d+|MAX)\s*\)|GETDATE\s*\(\s*\)|DATETIME2|BIT)\b/i.test(
    sql,
  );
}

export function findDatasetByReference(
  databases: Dataset[],
  datasetId: string,
  preferredEngineId?: EngineOptionId,
): Dataset | undefined {
  const target = normalizeDbKey(datasetId);
  const candidates = databases.filter((dataset) => {
    if (dataset.id === datasetId) return true;
    if (!target) return false;
    if (normalizeDbKey(dataset.id) === target) return true;
    if (normalizeDbKey(dataset.name) === target) return true;
    if (dataset.engineId) {
      const stripped = normalizeDbKey(dataset.id.replace(new RegExp(`^${dataset.engineId}-`, "i"), ""));
      if (stripped === target) return true;
    }
    return false;
  });
  if (candidates.length === 0) return undefined;
  return (
    candidates.find((d) => d.id === datasetId && (!d.engineId || d.engineId === preferredEngineId)) ??
    candidates.find((d) => !d.engineId || d.engineId === preferredEngineId) ??
    candidates.find((d) => d.id === datasetId) ??
    candidates[0]
  );
}

export function datasetMatchesEngineDb(
  dataset: Dataset,
  engineDbName: string,
  optionId?: EngineOptionId,
): boolean {
  const target = normalizeDbKey(engineDbName);
  if (!target) return false;
  if (normalizeDbKey(dataset.name) === target) return true;
  if (normalizeDbKey(dataset.id) === target) return true;
  if (optionId && normalizeDbKey(dataset.id) === normalizeDbKey(`${optionId}_${target}`)) {
    return true;
  }
  return false;
}

export function isDatasetForEngine(
  dataset: Dataset,
  optionId: EngineOptionId,
): boolean {
  if (!dataset.engineId) return true;
  return dataset.engineId === optionId;
}

export function filterDatasetsForEngine(
  databases: Dataset[],
  optionId: EngineOptionId,
): Dataset[] {
  return databases.filter((dataset) => isDatasetForEngine(dataset, optionId));
}

export function dbNameFromSql(sql: string, fallback: string): string {
  const { detectedName } = prepareSqlScript(sql);
  const genericFallback =
    !fallback.trim() ||
    /^(pasted|imported-db|custom|script)$/i.test(fallback.trim());
  if (detectedName) {
    return detectedName;
  }
  return genericFallback ? "custom_db" : fallback.trim();
}

export function tablesToDatasetTables(tables: TableInfo[]): Dataset["tables"] {
  return tables.map((table) => ({
    name: table.name,
    description: undefined,
    columns: table.columns.map((column) => {
      const key = table.foreignKeys.find(
        (relation) => relation.from === column.name,
      );
      return {
        name: column.name,
        type:
          column.type.trim().length > 0 ? column.type.toLowerCase() : "text",
        primaryKey: column.primaryKey,
        foreignKey:
          key === undefined
            ? undefined
            : { table: key.table, column: key.to },
      };
    }),
  }));
}

export function tablesFromDataset(dataset: Dataset): TableInfo[] {
  return dataset.tables.map((table) => ({
    name: table.name,
    columns: table.columns.map((column, index) => ({
      cid: index,
      name: column.name,
      type: column.type,
      notNull: false,
      defaultValue: null,
      primaryKey: Boolean(column.primaryKey),
    })),
    sampleRows: [],
    primaryKey: table.columns
      .filter((column) => column.primaryKey)
      .map((column) => column.name),
    foreignKeys: table.columns
      .filter((column) => column.foreignKey !== undefined)
      .map((column) => ({
        from: column.name,
        table: column.foreignKey!.table,
        to: column.foreignKey!.column,
      })),
  }));
}

export async function buildDatasetFromSql(
  name: string,
  sql: string,
  engine?: {
    engineId?: EngineOptionId;
    dialect?: EngineDialect;
    sourceDialect?: EngineDialect;
    sharedAcrossEngines?: boolean;
  },
): Promise<Dataset> {
  const bridge = window.logixzen?.database;
  if (bridge === undefined) {
    throw new Error(BRIDGE_ERROR);
  }
  const { cleanSql, detectedName } = prepareSqlScript(sql);
  if (cleanSql.trim().length === 0) {
    throw new Error("No executable SQL statements found.");
  }
  const trimmed = name.trim() || detectedName || "custom_db";
  const sourceDialect = engine?.sourceDialect ?? "sqlite";
  const activeDialect = engine?.dialect ?? sourceDialect;
  const initSql = resolveAdaptedSetupSql(cleanSql, sourceDialect, activeDialect);
  await bridge.initialize(initSql, trimmed, true);
  const tables = await bridge.getSchema();
  if (tables.length === 0) {
    throw new Error(
      "SQL script did not create any tables. Include CREATE TABLE statements and seed rows.",
    );
  }
  const baseSlug = slugify(trimmed);
  const tablePreview = tables
    .slice(0, 4)
    .map((t) => t.name)
    .join(", ");
  return {
    id:
      engine?.engineId && !engine?.sharedAcrossEngines
        ? `${engine.engineId}-${baseSlug}`
        : baseSlug,
    name: trimmed,
    description: `SQL database (${tables.length} table${tables.length === 1 ? "" : "s"}: ${tablePreview}${tables.length > 4 ? ", …" : ""}).`,
    setupSql: cleanSql,
    tables: tablesToDatasetTables(tables),
    engineId: engine?.sharedAcrossEngines ? undefined : engine?.engineId,
    dialect: sourceDialect,
  };
}
