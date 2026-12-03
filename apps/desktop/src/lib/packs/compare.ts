import type { SqlResult, SqlRow } from "@/shared/desktop-api";

export interface CompareOptions {
  orderMatters?: boolean;
  columnNamesMatter?: boolean;
  floatTolerance?: number;
  caseSensitiveStrings?: boolean;
}

export interface CompareResult {
  match: boolean;
  message?: string;
}

function normalizeDate(value: Date): string {
  const iso = value.toISOString();
  if (iso.endsWith("T00:00:00.000Z")) return iso.slice(0, 10);
  return iso;
}

function parseNumericCandidate(value: unknown): number | null {
  if (typeof value === "number") {
    return Number.isFinite(value) ? value : null;
  }
  if (typeof value === "bigint") {
    const num = Number(value);
    return Number.isSafeInteger(num) ? num : null;
  }
  if (typeof value === "boolean") {
    return value ? 1 : 0;
  }
  if (typeof value === "string") {
    const trimmed = value.trim();
    if (!trimmed || !/^-?\d+(?:\.\d+)?$/.test(trimmed)) return null;
    if (/^-?0\d/.test(trimmed)) return null;
    const num = Number(trimmed);
    return Number.isFinite(num) ? num : null;
  }
  return null;
}

function normalizeCell(value: unknown, caseSensitiveStrings: boolean): unknown {
  if (value === null || value === undefined) return null;
  if (value instanceof Date) return normalizeDate(value);
  if (typeof value === "bigint") return value.toString();
  if (typeof value === "string") {
    const trimmed = value.trim();
    return caseSensitiveStrings ? trimmed : trimmed.toLowerCase();
  }
  if (typeof value === "boolean") return value ? 1 : 0;
  return value;
}

function cellsEqual(
  aRaw: unknown,
  bRaw: unknown,
  floatTolerance: number,
  caseSensitiveStrings: boolean,
): boolean {
  const a = normalizeCell(aRaw, caseSensitiveStrings);
  const b = normalizeCell(bRaw, caseSensitiveStrings);
  if (a === null && b === null) return true;
  if (a === null || b === null) return false;

  const numA = parseNumericCandidate(aRaw);
  const numB = parseNumericCandidate(bRaw);
  if (numA !== null && numB !== null) {
    return Math.abs(numA - numB) <= floatTolerance;
  }

  if (typeof a === "bigint" && typeof b === "bigint") return a === b;
  return String(a) === String(b);
}

function cellSortKey(value: unknown, caseSensitiveStrings: boolean): string {
  const norm = normalizeCell(value, caseSensitiveStrings);
  if (norm === null) return "0:";
  const num = parseNumericCandidate(value);
  if (num !== null) {
    const sign = num < 0 ? "-" : "+";
    const absStr = Math.abs(num).toFixed(12).padStart(28, "0");
    return num < 0 ? `1:-${invertDigits(absStr)}` : `1:${sign}${absStr}`;
  }
  return `2:${String(norm)}`;
}

function invertDigits(text: string): string {
  let out = "";
  for (let i = 0; i < text.length; i++) {
    const ch = text[i]!;
    out += ch >= "0" && ch <= "9" ? String(9 - Number(ch)) : ch;
  }
  return out;
}

function rowToTuple(row: SqlRow, columns: string[]): unknown[] {
  return columns.map((col) => row[col]);
}

function rowsEqualOrdered(
  actualRows: unknown[][],
  expectedRows: unknown[][],
  floatTolerance: number,
  caseSensitiveStrings: boolean,
): boolean {
  if (actualRows.length !== expectedRows.length) return false;
  for (let r = 0; r < actualRows.length; r++) {
    const aRow = actualRows[r]!;
    const eRow = expectedRows[r]!;
    if (aRow.length !== eRow.length) return false;
    for (let c = 0; c < aRow.length; c++) {
      if (!cellsEqual(aRow[c], eRow[c], floatTolerance, caseSensitiveStrings)) {
        return false;
      }
    }
  }
  return true;
}

function rowKey(row: unknown[], caseSensitiveStrings: boolean): string {
  return row.map((cell) => cellSortKey(cell, caseSensitiveStrings)).join("\u0001");
}

function rowsEqualUnordered(
  actualRows: unknown[][],
  expectedRows: unknown[][],
  floatTolerance: number,
  caseSensitiveStrings: boolean,
): boolean {
  if (actualRows.length !== expectedRows.length) return false;
  const sortedActual = [...actualRows].sort((a, b) =>
    rowKey(a, caseSensitiveStrings).localeCompare(rowKey(b, caseSensitiveStrings)),
  );
  const sortedExpected = [...expectedRows].sort((a, b) =>
    rowKey(a, caseSensitiveStrings).localeCompare(rowKey(b, caseSensitiveStrings)),
  );
  if (rowsEqualOrdered(sortedActual, sortedExpected, floatTolerance, caseSensitiveStrings)) {
    return true;
  }
  if (floatTolerance <= 0) return false;

  const matched = new Uint8Array(sortedExpected.length);
  for (const aRow of sortedActual) {
    let found = false;
    for (let j = 0; j < sortedExpected.length; j++) {
      if (matched[j] === 1) continue;
      const eRow = sortedExpected[j]!;
      let rowOk = aRow.length === eRow.length;
      for (let c = 0; rowOk && c < aRow.length; c++) {
        if (!cellsEqual(aRow[c], eRow[c], floatTolerance, caseSensitiveStrings)) {
          rowOk = false;
        }
      }
      if (rowOk) {
        matched[j] = 1;
        found = true;
        break;
      }
    }
    if (!found) return false;
  }
  return true;
}

export function compareSqlResults(
  actual: SqlResult,
  expected: SqlResult,
  options: CompareOptions = {},
): CompareResult {
  const {
    orderMatters = false,
    columnNamesMatter = false,
    floatTolerance = 0.001,
    caseSensitiveStrings = false,
  } = options;

  if (actual.error) {
    return { match: false, message: actual.error };
  }
  if (expected.error) {
    return { match: false, message: expected.error };
  }

  if (actual.rows.length !== expected.rows.length) {
    return {
      match: false,
      message: `Expected ${expected.rows.length} rows, got ${actual.rows.length}.`,
    };
  }

  if (actual.columns.length !== expected.columns.length) {
    return {
      match: false,
      message: `Expected ${expected.columns.length} columns, got ${actual.columns.length}.`,
    };
  }

  let actualColumnOrder = actual.columns;
  if (columnNamesMatter) {
    const actualByLower = new Map<string, string>();
    for (const col of actual.columns) {
      actualByLower.set(col.toLowerCase(), col);
    }
    const remapped: string[] = [];
    for (const expCol of expected.columns) {
      const matched = actualByLower.get(expCol.toLowerCase());
      if (!matched) {
        return {
          match: false,
          message: `Column mismatch. Expected: ${expected.columns.join(", ")}. Got: ${actual.columns.join(", ")}.`,
        };
      }
      remapped.push(matched);
    }
    actualColumnOrder = remapped;
  }

  const actualTuples = actual.rows.map((row) => rowToTuple(row, actualColumnOrder));
  const expectedTuples = expected.rows.map((row) => rowToTuple(row, expected.columns));

  const matched = orderMatters
    ? rowsEqualOrdered(actualTuples, expectedTuples, floatTolerance, caseSensitiveStrings)
    : rowsEqualUnordered(actualTuples, expectedTuples, floatTolerance, caseSensitiveStrings);

  return matched
    ? { match: true }
    : {
        match: false,
        message: orderMatters
          ? "Rows or sort order did not match expected output."
          : "Result rows did not match expected output.",
      };
}
