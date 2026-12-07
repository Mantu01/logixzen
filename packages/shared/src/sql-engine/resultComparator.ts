import type { SqlResult, SqlRow } from "./types";

export interface CompareOptions {
  orderMatters: boolean;
  columnNamesMatter: boolean;
  floatTolerance: number;
  caseSensitiveStrings: boolean;
}

export interface CompareResult {
  match: boolean;
  message: string;
  differences?: {
    missingRows?: SqlRow[];
    extraRows?: SqlRow[];
    firstMismatch?: { position: number; expected: SqlRow; actual: SqlRow };
  };
}

const DEFAULT_COMPARE_OPTIONS: CompareOptions = {
  orderMatters: true,
  columnNamesMatter: false,
  floatTolerance: 0.001,
  caseSensitiveStrings: true,
};

const DEFAULT_SQL_COMPARE_OPTIONS: CompareOptions = {
  orderMatters: false,
  columnNamesMatter: false,
  floatTolerance: 0.001,
  caseSensitiveStrings: false,
};

function normalizeDate(value: Date): string {
  const iso = value.toISOString();
  return iso.endsWith("T00:00:00.000Z") ? iso.slice(0, 10) : iso;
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

function cellsEqual(aRaw: unknown, bRaw: unknown, opts: CompareOptions): boolean {
  const a = normalizeCell(aRaw, opts.caseSensitiveStrings);
  const b = normalizeCell(bRaw, opts.caseSensitiveStrings);
  if (a === null && b === null) return true;
  if (a === null || b === null) return false;

  const numA = parseNumericCandidate(aRaw);
  const numB = parseNumericCandidate(bRaw);
  if (numA !== null && numB !== null) {
    return Math.abs(numA - numB) <= opts.floatTolerance;
  }

  return String(a) === String(b);
}

function invertDigits(text: string): string {
  let out = "";
  for (let i = 0; i < text.length; i++) {
    const ch = text[i]!;
    out += ch >= "0" && ch <= "9" ? String(9 - Number(ch)) : ch;
  }
  return out;
}

function cellSortKey(value: unknown, caseSensitiveStrings: boolean): string {
  const norm = normalizeCell(value, caseSensitiveStrings);
  if (norm === null) return "0:";
  const num = parseNumericCandidate(value);
  if (num !== null) {
    const absStr = Math.abs(num).toFixed(12).padStart(28, "0");
    return num < 0 ? `1:-${invertDigits(absStr)}` : `1:+${absStr}`;
  }
  return `2:${String(norm)}`;
}

function rowColumns(row: SqlRow, columns: string[]): string[] {
  return columns.length > 0 ? columns : Object.keys(row);
}

function tupleMatches(a: unknown[], b: unknown[], opts: CompareOptions): boolean {
  if (a.length !== b.length) return false;
  for (let i = 0; i < a.length; i++) {
    if (!cellsEqual(a[i], b[i], opts)) return false;
  }
  return true;
}

function rowKey(row: unknown[], caseSensitiveStrings: boolean): string {
  return row.map((cell) => cellSortKey(cell, caseSensitiveStrings)).join("\u0001");
}

function compareTuplesOrdered(
  actualTuples: unknown[][],
  expectedTuples: unknown[][],
  opts: CompareOptions,
): number {
  for (let i = 0; i < actualTuples.length; i++) {
    if (!tupleMatches(actualTuples[i]!, expectedTuples[i]!, opts)) {
      return i;
    }
  }
  return -1;
}

function rowsMatchUnordered(
  actualTuples: unknown[][],
  expectedTuples: unknown[][],
  opts: CompareOptions,
): boolean {
  if (actualTuples.length !== expectedTuples.length) return false;
  const sortedActual = [...actualTuples].sort((a, b) =>
    rowKey(a, opts.caseSensitiveStrings).localeCompare(rowKey(b, opts.caseSensitiveStrings)),
  );
  const sortedExpected = [...expectedTuples].sort((a, b) =>
    rowKey(a, opts.caseSensitiveStrings).localeCompare(rowKey(b, opts.caseSensitiveStrings)),
  );
  if (compareTuplesOrdered(sortedActual, sortedExpected, opts) === -1) {
    return true;
  }
  if (opts.floatTolerance <= 0) return false;

  const matched = new Uint8Array(sortedExpected.length);
  for (const aRow of sortedActual) {
    let found = false;
    for (let j = 0; j < sortedExpected.length; j++) {
      if (matched[j] === 1) continue;
      if (tupleMatches(aRow, sortedExpected[j]!, opts)) {
        matched[j] = 1;
        found = true;
        break;
      }
    }
    if (!found) return false;
  }
  return true;
}

export function compareResults(
  actual: SqlResult,
  expected: SqlResult,
  options: Partial<CompareOptions> = {},
): CompareResult {
  const opts = { ...DEFAULT_COMPARE_OPTIONS, ...options };

  if (actual.columns.length !== expected.columns.length) {
    return {
      match: false,
      message: `Column count mismatch: expected ${expected.columns.length}, got ${actual.columns.length}`,
    };
  }

  if (opts.columnNamesMatter) {
    const missingCol = expected.columns.find((col) => !actual.columns.includes(col));
    if (missingCol !== undefined) {
      return {
        match: false,
        message: `Column mismatch: expected column "${missingCol}"`,
      };
    }
  }

  if (actual.rows.length !== expected.rows.length) {
    return {
      match: false,
      message: `Row count mismatch: expected ${expected.rows.length}, got ${actual.rows.length}`,
      differences: {
        missingRows: expected.rows,
        extraRows: actual.rows,
      },
    };
  }

  const expectedCols = expected.columns;
  const actualCols = opts.columnNamesMatter
    ? expectedCols
    : actual.columns;

  const toOrdered = (rows: SqlRow[], cols: string[]) =>
    rows.map((row) => rowColumns(row, cols).map((col) => row[col] ?? null));

  const rawActualTuples = toOrdered(actual.rows, actualCols);
  const rawExpectedTuples = toOrdered(expected.rows, expectedCols);

  if (opts.orderMatters) {
    const mismatchIdx = compareTuplesOrdered(rawActualTuples, rawExpectedTuples, opts);
    if (mismatchIdx !== -1) {
      return {
        match: false,
        message: `Row ${mismatchIdx + 1} mismatch`,
        differences: {
          firstMismatch: {
            position: mismatchIdx,
            expected: expected.rows[mismatchIdx] ?? {},
            actual: actual.rows[mismatchIdx] ?? {},
          },
        },
      };
    }
    return { match: true, message: "Results match" };
  }

  if (!rowsMatchUnordered(rawActualTuples, rawExpectedTuples, opts)) {
    return {
      match: false,
      message: "Row 1 mismatch",
      differences: {
        firstMismatch: {
          position: 0,
          expected: expected.rows[0] ?? {},
          actual: actual.rows[0] ?? {},
        },
      },
    };
  }

  return { match: true, message: "Results match" };
}

export function compareSqlResults(
  actual: SqlResult,
  expected: SqlResult,
  options: Partial<CompareOptions> = {},
): { match: boolean; message?: string } {
  const opts = { ...DEFAULT_SQL_COMPARE_OPTIONS, ...options };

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
  if (opts.columnNamesMatter) {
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

  const actualTuples = actual.rows.map((row) =>
    actualColumnOrder.map((col) => row[col]),
  );
  const expectedTuples = expected.rows.map((row) =>
    expected.columns.map((col) => row[col]),
  );

  const matched = opts.orderMatters
    ? compareTuplesOrdered(actualTuples, expectedTuples, opts) === -1
    : rowsMatchUnordered(actualTuples, expectedTuples, opts);

  return matched
    ? { match: true }
    : {
        match: false,
        message: opts.orderMatters
          ? "Rows or sort order did not match expected output."
          : "Result rows did not match expected output.",
      };
}
