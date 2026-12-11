import type { SqlResult } from "../sql-engine/types";

export function dateKey(date: Date = new Date()): string {
  const month = String(date.getMonth() + 1).padStart(2, "0");
  const day = String(date.getDate()).padStart(2, "0");
  return `${date.getFullYear()}-${month}-${day}`;
}

export function exportToCsv(
  result: Pick<SqlResult, "columns" | "rows">,
): string {
  if (result.columns.length === 0) return "";
  const escape = (value: unknown): string => {
    if (value === null || value === undefined) return "";
    const text = typeof value === "object" ? JSON.stringify(value) : String(value);
    return /[",\n\r]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text;
  };
  return [
    result.columns.map(escape).join(","),
    ...result.rows.map((row) =>
      result.columns.map((column) => escape(row[column])).join(","),
    ),
  ].join("\n");
}

export function exportToJson(result: Pick<SqlResult, "rows">): string {
  return JSON.stringify(result.rows, null, 2);
}
