import type { EngineDialect } from "@/shared/engines";
import type { TableInfo } from "@/shared/desktop-api";
import type { StudioGridSort } from "@logixzen/ui/components/studio-data-grid";

export function quoteIdent(name: string, dialect: EngineDialect): string {
  if (dialect === "mysql") {
    return `\`${name.replace(/`/g, "``")}\``;
  }
  if (dialect === "tsql") {
    return `[${name.replace(/\]/g, "]]")}]`;
  }
  return `"${name.replace(/"/g, '""')}"`;
}

export function quoteSqlLiteral(value: unknown, dialect: EngineDialect): string {
  if (value === null || value === undefined) return "NULL";
  if (typeof value === "number") {
    return Number.isFinite(value) ? String(value) : "NULL";
  }
  if (typeof value === "bigint") return String(value);
  if (typeof value === "boolean") {
    if (dialect === "tsql") return value ? "1" : "0";
    return value ? "TRUE" : "FALSE";
  }
  if (typeof value === "object") {
    const json = JSON.stringify(value).replace(/'/g, "''");
    return `'${json}'`;
  }
  const str = String(value).replace(/'/g, "''");
  return dialect === "tsql" ? `N'${str}'` : `'${str}'`;
}

export function buildFilterWhereClause(
  columns: TableInfo["columns"],
  dialect: EngineDialect,
  searchTerm: string,
  filterColumn: string,
): string {
  const trimmed = searchTerm.trim();
  if (trimmed.length === 0 || columns.length === 0) return "";
  const escaped = trimmed.replace(/'/g, "''").replace(/%/g, "\\%").replace(/_/g, "\\_");
  const pattern = dialect === "tsql" ? `N'%${escaped}%'` : `'%${escaped}%'`;
  const targetCols =
    filterColumn === "__all__"
      ? columns
      : columns.filter((col) => col.name === filterColumn);
  if (targetCols.length === 0) return "";

  const conditions = targetCols.map((col) => {
    const ident = quoteIdent(col.name, dialect);
    if (dialect === "postgres") {
      return `CAST(${ident} AS TEXT) ILIKE ${pattern} ESCAPE '\\'`;
    }
    if (dialect === "mysql") {
      return `CAST(${ident} AS CHAR) LIKE ${pattern}`;
    }
    if (dialect === "tsql") {
      return `CAST(${ident} AS NVARCHAR(MAX)) LIKE ${pattern} ESCAPE '\\'`;
    }
    return `CAST(${ident} AS TEXT) LIKE ${pattern} ESCAPE '\\'`;
  });

  return `WHERE ${conditions.join(" OR ")}`;
}

export function buildCountQuery(
  table: TableInfo,
  dialect: EngineDialect,
  searchTerm: string,
  filterColumn: string,
): string {
  const tableIdent = quoteIdent(table.name, dialect);
  const whereClause = buildFilterWhereClause(
    table.columns,
    dialect,
    searchTerm,
    filterColumn,
  );
  return `SELECT COUNT(*) AS total FROM ${tableIdent}${whereClause ? ` ${whereClause}` : ""};`;
}

export function buildBrowseQuery({
  table,
  dialect,
  limit,
  offset,
  sort,
  searchTerm,
  filterColumn,
}: {
  table: TableInfo;
  dialect: EngineDialect;
  limit: number;
  offset: number;
  sort: StudioGridSort | null;
  searchTerm: string;
  filterColumn: string;
}): string {
  const tableIdent = quoteIdent(table.name, dialect);
  const whereClause = buildFilterWhereClause(
    table.columns,
    dialect,
    searchTerm,
    filterColumn,
  );
  const validSortCol =
    sort !== null && table.columns.some((col) => col.name === sort.column)
      ? sort
      : null;

  const pkCols = table.primaryKey ?? [];
  const orderByClause =
    validSortCol !== null
      ? `ORDER BY ${quoteIdent(validSortCol.column, dialect)} ${validSortCol.direction === "desc" ? "DESC" : "ASC"}`
      : dialect === "tsql"
        ? pkCols.length > 0
          ? `ORDER BY ${pkCols.map((pk) => quoteIdent(pk, dialect)).join(", ")}`
          : table.columns[0]
            ? `ORDER BY ${quoteIdent(table.columns[0].name, dialect)}`
            : "ORDER BY (SELECT NULL)"
        : "";

  const parts = [`SELECT * FROM ${tableIdent}`];
  if (whereClause) parts.push(whereClause);
  if (orderByClause) parts.push(orderByClause);

  if (dialect === "tsql") {
    parts.push(`OFFSET ${Math.max(0, offset)} ROWS FETCH NEXT ${Math.max(1, limit)} ROWS ONLY`);
  } else {
    parts.push(`LIMIT ${Math.max(1, limit)} OFFSET ${Math.max(0, offset)}`);
  }

  return `${parts.join(" ")};`;
}

function buildRowPredicate(
  row: Record<string, unknown>,
  table: TableInfo,
  dialect: EngineDialect,
): string | null {
  const pkCols =
    (table.primaryKey?.length ?? 0) > 0
      ? table.primaryKey!
      : table.columns.filter((col) => col.primaryKey).map((col) => col.name);
  const keys =
    pkCols.length > 0
      ? pkCols
      : table.columns.map((col) => col.name);
  if (keys.length === 0) return null;

  const clauses = keys.map((key) => {
    const ident = quoteIdent(key, dialect);
    const val = row[key];
    if (val === null || val === undefined) {
      return `${ident} IS NULL`;
    }
    return `${ident} = ${quoteSqlLiteral(val, dialect)}`;
  });

  return clauses.join(" AND ");
}

export type ColumnInputKind =
  | "boolean"
  | "integer"
  | "decimal"
  | "date"
  | "time"
  | "datetime"
  | "uuid"
  | "json"
  | "binary"
  | "text";

const BINARY_TYPES = new Set([
  "binary",
  "varbinary",
  "blob",
  "tinyblob",
  "mediumblob",
  "longblob",
  "bytea",
  "image",
]);

const INTEGER_TYPES = new Set([
  "tinyint",
  "smallint",
  "mediumint",
  "int",
  "integer",
  "bigint",
  "int2",
  "int4",
  "int8",
  "smallserial",
  "serial",
  "bigserial",
]);

const DECIMAL_TYPES = new Set([
  "decimal",
  "numeric",
  "number",
  "dec",
  "float",
  "float4",
  "float8",
  "double",
  "double precision",
  "real",
  "money",
  "smallmoney",
]);

const DATETIME_TYPES = new Set([
  "timestamp",
  "timestamptz",
  "datetime",
  "datetime2",
  "smalldatetime",
  "datetimeoffset",
]);

export function columnInputKind(columnType: string): ColumnInputKind {
  const normalized = columnType.trim().toLowerCase();
  const base = normalized
    .replace(/\([^)]*\)/g, " ")
    .replace(/\b(unsigned|zerofill|without time zone|with time zone)\b/g, " ")
    .replace(/\s+/g, " ")
    .trim();
  if (base === "bool" || base === "boolean") return "boolean";
  if (base === "bit" && !/\(\s*[2-9]\d*\s*\)/.test(normalized)) return "boolean";
  if (base === "tinyint" && /^tinyint\s*\(\s*1\s*\)/.test(normalized)) return "boolean";
  if (INTEGER_TYPES.has(base) || base === "year") return "integer";
  if (DECIMAL_TYPES.has(base)) return "decimal";
  if (base === "date") return "date";
  if (base === "time" || base === "timetz") return "time";
  if (DATETIME_TYPES.has(base)) return "datetime";
  if (base === "uuid" || base === "uniqueidentifier") return "uuid";
  if (base === "json" || base === "jsonb") return "json";
  if (BINARY_TYPES.has(base)) return "binary";
  return "text";
}

export function validateColumnValue(
  kind: ColumnInputKind,
  raw: string,
): string | null {
  const value = raw.trim();
  if (kind === "integer") {
    return /^[+-]?\d+$/.test(value) ? null : "Enter a whole number.";
  }
  if (kind === "decimal") {
    return /^[+-]?(?:\d+(?:\.\d*)?|\.\d+)(?:[eE][+-]?\d+)?$/.test(value)
      ? null
      : "Enter a valid number.";
  }
  if (kind === "boolean") {
    return /^(true|false|1|0)$/i.test(value) ? null : "Choose true or false.";
  }
  if (kind === "date") {
    return /^\d{4}-\d{2}-\d{2}$/.test(value) ? null : "Choose a date.";
  }
  if (kind === "time") {
    return /^\d{2}:\d{2}(?::\d{2})?$/.test(value) ? null : "Choose a time.";
  }
  if (kind === "datetime") {
    return /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(?::\d{2})?$/.test(value)
      ? null
      : "Choose a date and time.";
  }
  if (kind === "uuid") {
    return /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(
      value,
    )
      ? null
      : "Enter a valid UUID.";
  }
  if (kind === "json") {
    try {
      JSON.parse(value);
      return null;
    } catch {
      return "Enter valid JSON.";
    }
  }
  if (kind === "binary") {
    return /^(?:[0-9a-f]{2})+$/i.test(value.replace(/\s+/g, ""))
      ? null
      : "Enter an even number of hexadecimal digits.";
  }
  return null;
}

export function formatColumnLiteral(
  raw: string,
  columnType: string,
  useNull: boolean,
  dialect: EngineDialect,
): string {
  if (useNull) return "NULL";
  const kind = columnInputKind(columnType);
  const value = raw.trim();
  const quote = (text: string): string =>
    dialect === "mysql"
      ? `'${text.replace(/\\/g, "\\\\").replace(/'/g, "''")}'`
      : `'${text.replace(/'/g, "''")}'`;

  if (kind === "boolean") {
    const truthy = /^(true|1)$/i.test(value);
    if (dialect === "postgres" || dialect === "sqlite") {
      return truthy ? "TRUE" : "FALSE";
    }
    return truthy ? "1" : "0";
  }
  if (kind === "integer" || kind === "decimal") return value;
  if (kind === "date") {
    return dialect === "postgres" ? `DATE ${quote(value)}` : quote(value);
  }
  if (kind === "time") {
    return dialect === "postgres" ? `TIME ${quote(value)}` : quote(value);
  }
  if (kind === "datetime") {
    const normalized = value.replace("T", " ");
    if (dialect === "postgres") return `TIMESTAMP ${quote(normalized)}`;
    return dialect === "tsql" ? `N'${normalized.replace(/'/g, "''")}'` : quote(normalized);
  }
  if (kind === "binary") {
    const hex = value.replace(/\s+/g, "").toUpperCase();
    if (dialect === "postgres") return quote("\\x" + hex);
    if (dialect === "tsql") return `0x${hex}`;
    return `X'${hex}'`;
  }
  return quoteSqlLiteral(value, dialect);
}

export function buildInsertRowQuery(
  table: TableInfo,
  values: Array<{ column: string; useNull: boolean; raw: string; omit?: boolean }>,
  dialect: EngineDialect,
): string {
  const included = values.filter((entry) => !entry.omit);
  const tableIdent = quoteIdent(table.name, dialect);
  if (included.length === 0) {
    if (dialect === "mysql") {
      return `INSERT INTO ${tableIdent} () VALUES ();`;
    }
    return `INSERT INTO ${tableIdent} DEFAULT VALUES;`;
  }
  const colList = included.map((entry) => quoteIdent(entry.column, dialect)).join(", ");
  const valList = included
    .map((entry) => {
      const col = table.columns.find((c) => c.name === entry.column);
      return formatColumnLiteral(
        entry.raw,
        col?.type ?? "",
        entry.useNull,
        dialect,
      );
    })
    .join(", ");

  return `INSERT INTO ${tableIdent} (${colList}) VALUES (${valList});`;
}

export function buildUpdateCellQuery(
  table: TableInfo,
  row: Record<string, unknown>,
  columnName: string,
  nextValue: { useNull: boolean; raw: string },
  dialect: EngineDialect,
): string | null {
  const where = buildRowPredicate(row, table, dialect);
  if (where === null) return null;
  const col = table.columns.find((c) => c.name === columnName);
  const literal = formatColumnLiteral(
    nextValue.raw,
    col?.type ?? "",
    nextValue.useNull,
    dialect,
  );

  return `UPDATE ${quoteIdent(table.name, dialect)} SET ${quoteIdent(columnName, dialect)} = ${literal} WHERE ${where};`;
}

export function buildDeleteRowsQuery(
  table: TableInfo,
  rows: Array<Record<string, unknown>>,
  dialect: EngineDialect,
): string | null {
  const predicates = rows
    .map((row) => buildRowPredicate(row, table, dialect))
    .filter((clause): clause is string => clause !== null);
  if (predicates.length === 0) return null;
  const tableIdent = quoteIdent(table.name, dialect);
  const where = predicates.map((p) => `(${p})`).join(" OR ");
  return `DELETE FROM ${tableIdent} WHERE ${where};`;
}

export function serializeRowsToCsv(
  columns: string[],
  rows: Array<Record<string, unknown>>,
): string {
  const escape = (val: unknown): string => {
    if (val === null || val === undefined) return "";
    const str = typeof val === "object" ? JSON.stringify(val) : String(val);
    if (/[",\n\r]/.test(str)) {
      return `"${str.replace(/"/g, '""')}"`;
    }
    return str;
  };
  const header = columns.map(escape).join(",");
  const body = rows.map((row) => columns.map((col) => escape(row[col])).join(","));
  return [header, ...body].join("\n");
}
