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
      if (entry.useNull) return "NULL";
      const col = table.columns.find((c) => c.name === entry.column);
      const t = (col?.type ?? "").toLowerCase();
      if (/^(bool|boolean)\b/.test(t) && (entry.raw === "true" || entry.raw === "false")) {
        return quoteSqlLiteral(entry.raw === "true", dialect);
      }
      if (
        /^(int|integer|bigint|smallint|tinyint|decimal|numeric|float|double|real)\b/.test(t) &&
        entry.raw.trim() !== "" &&
        !Number.isNaN(Number(entry.raw))
      ) {
        return String(Number(entry.raw));
      }
      return quoteSqlLiteral(entry.raw, dialect);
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
  const t = (col?.type ?? "").toLowerCase();
  let literal: string;
  if (nextValue.useNull) {
    literal = "NULL";
  } else if (
    /^(bool|boolean)\b/.test(t) &&
    (nextValue.raw === "true" || nextValue.raw === "false")
  ) {
    literal = quoteSqlLiteral(nextValue.raw === "true", dialect);
  } else if (
    /^(int|integer|bigint|smallint|tinyint|decimal|numeric|float|double|real)\b/.test(t) &&
    nextValue.raw.trim() !== "" &&
    !Number.isNaN(Number(nextValue.raw))
  ) {
    literal = String(Number(nextValue.raw));
  } else {
    literal = quoteSqlLiteral(nextValue.raw, dialect);
  }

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
