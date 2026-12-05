import type { Dataset } from "@logixzen/shared/content";
import { splitStatements } from "@logixzen/shared/sql-engine";
import type { TableInfo } from "@/shared/desktop-api";
import { resolveAdaptedSetupSql } from "@/shared/dialect-sql";
import type { EngineDialect, EngineOptionId } from "@/shared/engines";
import { slugify, unwrapCodeFence } from "@/shared/format";
import { stripLeadingComments } from "@/shared/sql";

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
  return unwrapCodeFence(rawSql);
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
    const head = stripLeadingComments(stmt).trim();
    if (!head) continue;
    const createDb = CREATE_DATABASE_RE.exec(head);
    if (createDb?.[1]) {
      controlDbName ??= unquoteSqlIdent(createDb[1]);
      strippedControl = true;
      continue;
    }
    const useDb = USE_DATABASE_RE.exec(head);
    if (useDb?.[1]) {
      controlDbName ??= unquoteSqlIdent(useDb[1]);
      strippedControl = true;
      continue;
    }
    const createTable = CREATE_TABLE_RE.exec(head);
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

const TABLE_IDENT_PATTERN = `(?:"[^"]+"|\`[^\`]+\`|\\[[^\\]]+\\]|[A-Za-z_][A-Za-z0-9_$-]*)`;
const CREATE_TABLE_BODY_RE = new RegExp(
  `^\\s*CREATE\\s+(?:TEMP(?:ORARY)?\\s+)?TABLE\\s+(?:IF\\s+NOT\\s+EXISTS\\s+)?(?:${TABLE_IDENT_PATTERN}\\s*\\.\\s*)?(${TABLE_IDENT_PATTERN})\\s*\\(`,
  "i",
);

const COLUMN_CONSTRAINT_RE =
  /\b(?:PRIMARY\s+KEY|NOT\s+NULL|NULL|DEFAULT|REFERENCES|CHECK|UNIQUE|COLLATE|GENERATED|AUTO_INCREMENT|AUTOINCREMENT|IDENTITY|CONSTRAINT|ON\s+DELETE|ON\s+UPDATE|COMMENT|AS)\b/i;

function scanQuotedOrComment(sql: string, index: number): number {
  const ch = sql[index];
  if (ch === "'" || ch === '"' || ch === "`") {
    let i = index + 1;
    while (i < sql.length) {
      if (sql[i] === "\\" && ch === "'") {
        i += 2;
        continue;
      }
      if (sql[i] === ch) {
        if (sql[i + 1] === ch) {
          i += 2;
          continue;
        }
        return i + 1;
      }
      i += 1;
    }
    return sql.length;
  }
  if (ch === "[") {
    const close = sql.indexOf("]", index + 1);
    return close === -1 ? sql.length : close + 1;
  }
  if (ch === "-" && sql[index + 1] === "-") {
    const nl = sql.indexOf("\n", index + 2);
    return nl === -1 ? sql.length : nl + 1;
  }
  if (ch === "/" && sql[index + 1] === "*") {
    const end = sql.indexOf("*/", index + 2);
    return end === -1 ? sql.length : end + 2;
  }
  return index;
}

function extractParenBody(sql: string, openParenIndex: number): string | null {
  let depth = 0;
  let i = openParenIndex;
  while (i < sql.length) {
    const next = scanQuotedOrComment(sql, i);
    if (next !== i) {
      i = next;
      continue;
    }
    const ch = sql[i];
    if (ch === "(") depth += 1;
    else if (ch === ")") {
      depth -= 1;
      if (depth === 0) return sql.slice(openParenIndex + 1, i);
    }
    i += 1;
  }
  return null;
}

function splitTopLevelCommas(body: string): string[] {
  const items: string[] = [];
  let start = 0;
  let depth = 0;
  let i = 0;
  while (i < body.length) {
    const next = scanQuotedOrComment(body, i);
    if (next !== i) {
      i = next;
      continue;
    }
    const ch = body[i];
    if (ch === "(") depth += 1;
    else if (ch === ")" && depth > 0) depth -= 1;
    else if (ch === "," && depth === 0) {
      items.push(body.slice(start, i));
      start = i + 1;
    }
    i += 1;
  }
  items.push(body.slice(start));
  return items;
}

function stripClauseComments(clause: string): string {
  return clause
    .replace(/\/\*[\s\S]*?\*\//g, " ")
    .replace(/--[^\n]*/g, " ")
    .trim();
}

export function extractTablesFromSql(sql: string): TableInfo[] {
  const tables: TableInfo[] = [];
  const parsed = splitStatements(sql);
  for (const entry of parsed) {
    const cleaned = stripLeadingComments(entry.sql).trim();
    const match = CREATE_TABLE_BODY_RE.exec(cleaned);
    if (!match?.[1]) continue;
    const openParen = match[0].length - 1;
    const body = extractParenBody(cleaned, openParen);
    if (body === null) continue;

    const tableName = unquoteSqlIdent(match[1]);
    const columns: Array<{
      cid: number;
      name: string;
      type: string;
      notNull: boolean;
      primaryKey: boolean;
      autoIncrement: boolean;
    }> = [];
    const tablePk = new Set<string>();
    const foreignKeys: TableInfo["foreignKeys"] = [];

    for (const rawItem of splitTopLevelCommas(body)) {
      let item = stripClauseComments(rawItem);
      if (!item) continue;
      item = item.replace(
        new RegExp(`^CONSTRAINT\\s+${TABLE_IDENT_PATTERN}\\s+`, "i"),
        "",
      );

      const pkTableMatch = /^PRIMARY\s+KEY\s*\(([^)]+)\)/i.exec(item);
      if (pkTableMatch?.[1]) {
        for (const col of pkTableMatch[1].split(",")) {
          const colName = unquoteSqlIdent(col.replace(/\b(?:ASC|DESC)\b/gi, ""));
          if (colName) tablePk.add(colName.toLowerCase());
        }
        continue;
      }

      const fkTableMatch = new RegExp(
        `^FOREIGN\\s+KEY\\s*\\(([^)]+)\\)\\s*REFERENCES\\s+(?:${TABLE_IDENT_PATTERN}\\s*\\.\\s*)?(${TABLE_IDENT_PATTERN})\\s*\\(([^)]+)\\)`,
        "i",
      ).exec(item);
      if (fkTableMatch?.[1] && fkTableMatch[2] && fkTableMatch[3]) {
        const fromCols = fkTableMatch[1].split(",").map((c) => unquoteSqlIdent(c));
        const toCols = fkTableMatch[3].split(",").map((c) => unquoteSqlIdent(c));
        const refTable = unquoteSqlIdent(fkTableMatch[2]);
        for (let idx = 0; idx < fromCols.length; idx += 1) {
          const from = fromCols[idx];
          if (!from) continue;
          foreignKeys.push({
            from,
            table: refTable,
            to: toCols[idx] ?? toCols[0] ?? from,
          });
        }
        continue;
      }

      if (/^(?:UNIQUE|CHECK|INDEX|KEY|EXCLUDE|SPATIAL|FULLTEXT)\b/i.test(item)) {
        continue;
      }

      const colMatch = new RegExp(`^(${TABLE_IDENT_PATTERN})\\s*([\\s\\S]*)$`).exec(
        item,
      );
      if (!colMatch?.[1]) continue;
      const colName = unquoteSqlIdent(colMatch[1]);
      const rest = (colMatch[2] ?? "").trim();
      const withoutStrings = rest.replace(/'(?:''|\\'|[^'])*'/g, "''");
      const constraintPos = COLUMN_CONSTRAINT_RE.exec(withoutStrings);
      const rawType = (
        constraintPos ? rest.slice(0, constraintPos.index) : rest
      )
        .replace(/\s+/g, " ")
        .trim();

      const inlinePk = /\bPRIMARY\s+KEY\b/i.test(withoutStrings);
      const notNull = inlinePk || /\bNOT\s+NULL\b/i.test(withoutStrings);
      const autoIncrement =
        /\b(?:AUTO_INCREMENT|AUTOINCREMENT|IDENTITY|SERIAL|BIGSERIAL|SMALLSERIAL)\b/i.test(
          withoutStrings,
        );
      if (inlinePk) {
        tablePk.add(colName.toLowerCase());
      }

      const inlineFkMatch = new RegExp(
        `\\bREFERENCES\\s+(?:${TABLE_IDENT_PATTERN}\\s*\\.\\s*)?(${TABLE_IDENT_PATTERN})(?:\\s*\\(\\s*(${TABLE_IDENT_PATTERN})\\s*\\))?`,
        "i",
      ).exec(withoutStrings);
      if (inlineFkMatch?.[1]) {
        foreignKeys.push({
          from: colName,
          table: unquoteSqlIdent(inlineFkMatch[1]),
          to: inlineFkMatch[2] ? unquoteSqlIdent(inlineFkMatch[2]) : colName,
        });
      }

      columns.push({
        cid: columns.length,
        name: colName,
        type: rawType || "text",
        notNull,
        primaryKey: inlinePk,
        autoIncrement,
      });
    }

    const finalColumns = columns.map((col) => ({
      cid: col.cid,
      name: col.name,
      type: col.type,
      notNull: col.notNull,
      defaultValue: null,
      primaryKey: col.primaryKey || tablePk.has(col.name.toLowerCase()),
      ...(col.autoIncrement ? { autoIncrement: true } : {}),
    }));

    tables.push({
      name: tableName,
      columns: finalColumns,
      sampleRows: [],
      primaryKey: finalColumns
        .filter((col) => col.primaryKey)
        .map((col) => col.name),
      foreignKeys,
    });
  }
  return tables;
}

export async function buildDatasetFromSql(
  name: string,
  sql: string,
  engine?: {
    engineId?: EngineOptionId;
    dialect?: EngineDialect;
    sourceDialect?: EngineDialect;
    sharedAcrossEngines?: boolean;
    reset?: boolean;
    syncEngine?: boolean;
  },
): Promise<Dataset> {
  const { cleanSql, detectedName } = prepareSqlScript(sql);
  if (cleanSql.trim().length === 0) {
    throw new Error("No executable SQL statements found.");
  }
  const trimmed = name.trim() || detectedName || "custom_db";
  const sourceDialect = engine?.sourceDialect ?? "sqlite";
  const activeDialect = engine?.dialect ?? sourceDialect;
  const bridge =
    typeof window !== "undefined" ? window.logixzen?.database : undefined;

  let tables: TableInfo[];
  if (bridge !== undefined && engine?.syncEngine !== false) {
    const initSql = resolveAdaptedSetupSql(cleanSql, sourceDialect, activeDialect);
    await bridge.initialize(initSql, trimmed, engine?.reset ?? true);
    tables = await bridge.getSchema();
  } else {
    tables = extractTablesFromSql(cleanSql);
  }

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
