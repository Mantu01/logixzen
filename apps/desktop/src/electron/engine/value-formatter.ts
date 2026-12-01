import type { SqlRow } from "../../shared/desktop-api";

const MAX_STRING_LENGTH = 10000;

function formatSqlValue(val: unknown): unknown {
  if (val === null || val === undefined) {
    return null;
  }
  if (typeof val === "bigint") {
    return val.toString();
  }
  if (val instanceof Date) {
    return val.toISOString();
  }
  if (val instanceof Uint8Array) {
    const preview = Buffer.from(val.subarray(0, 16)).toString("hex");
    return `<binary ${val.byteLength} bytes: 0x${preview}${val.byteLength > 16 ? "..." : ""}>`;
  }
  if (typeof val === "string") {
    if (val.length > MAX_STRING_LENGTH) {
      return `${val.slice(0, 1000)}... [truncated, total ${val.length} characters]`;
    }
    return val;
  }
  if (typeof val === "object") {
    try {
      return JSON.stringify(val);
    } catch {
      return String(val);
    }
  }
  return val;
}

export function formatSqlRow(row: Record<string, unknown>): SqlRow {
  const formatted: SqlRow = {};
  for (const [key, value] of Object.entries(row)) {
    formatted[key] = formatSqlValue(value);
  }
  return formatted;
}
