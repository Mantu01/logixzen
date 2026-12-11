import type { EngineDialect } from "./engines";

interface SplitResult {
  statements: string[];
  error?: string;
}

interface DatabaseTarget {
  name: string;
  ifClause: boolean;
  tail: string;
}

const IDENT_PATTERN =
  "(?:\\[[^\\]]+\\]|\"[^\"]+\"|`[^`]+`|'[^']+'|[A-Za-z_][\\w-]*)";
const USE_RE = new RegExp(`^USE\\s+(${IDENT_PATTERN})$`, "i");
const CONNECT_RE = new RegExp(`^\\\\c(?:onnect)?\\s+(${IDENT_PATTERN})$`, "i");
const CREATE_DATABASE_RE = new RegExp(
  `^CREATE\\s+DATABASE\\s+(IF\\s+NOT\\s+EXISTS\\s+)?(${IDENT_PATTERN})(?:\\s+([\\s\\S]*))?$`,
  "i",
);
const DROP_DATABASE_RE = new RegExp(
  `^DROP\\s+DATABASE\\s+(IF\\s+EXISTS\\s+)?(${IDENT_PATTERN})(?:\\s+([\\s\\S]*))?$`,
  "i",
);
const TSQL_CONTROL_RE = new RegExp(
  `^(CREATE\\s+DATABASE\\b[^;\\n]*(?:;|$)|DROP\\s+DATABASE\\b[^;\\n]*(?:;|$)|USE\\s+${IDENT_PATTERN}(?:\\s*;)?)`,
  "i",
);

const QUOTE_PAIRS: Record<string, string> = {
  "[": "]",
  '"': '"',
  "`": "`",
  "'": "'",
};

export function unquoteIdentifier(name: string): string {
  const value = name.trim();
  if (value.length >= 2) {
    const first = value.charAt(0);
    const last = value.charAt(value.length - 1);
    if (QUOTE_PAIRS[first] === last) {
      return value.slice(1, -1).trim();
    }
  }
  return value;
}

function skipWhitespaceAndComments(text: string, start: number): number {
  let index = start;
  const length = text.length;
  while (index < length) {
    while (index < length && /\s/.test(text[index] ?? "")) {
      index += 1;
    }
    if (text[index] === "-" && text[index + 1] === "-") {
      const newline = text.indexOf("\n", index + 2);
      index = newline === -1 ? length : newline + 1;
      continue;
    }
    if (text[index] === "/" && text[index + 1] === "*") {
      const close = text.indexOf("*/", index + 2);
      index = close === -1 ? length : close + 2;
      continue;
    }
    break;
  }
  return index;
}

export function stripLeadingComments(sql: string): string {
  return sql.slice(skipWhitespaceAndComments(sql, 0));
}

function parseSingleIdentCommand(sql: string, regex: RegExp): string | null {
  const cleaned = stripLeadingComments(sql).trim().replace(/;+\s*$/, "");
  const match = regex.exec(cleaned);
  if (match === null) return null;
  const name = unquoteIdentifier(match[1] ?? "");
  return name.length > 0 ? name : null;
}

export function parseUseStatement(sql: string): string | null {
  return parseSingleIdentCommand(sql, USE_RE);
}

export function parseConnectStatement(sql: string): string | null {
  return parseSingleIdentCommand(sql, CONNECT_RE);
}

function parseDatabaseTarget(
  sql: string,
  regex: RegExp,
): DatabaseTarget | null {
  const stripped = stripLeadingComments(sql).trim().replace(/;+\s*$/, "").trim();
  const match = regex.exec(stripped);
  if (match === null) return null;
  const name = unquoteIdentifier(match[2] ?? "");
  if (name.length === 0) return null;
  return {
    name,
    ifClause: (match[1] ?? "").trim().length > 0,
    tail: (match[3] ?? "").trim(),
  };
}

export function parseCreateDatabase(sql: string): DatabaseTarget | null {
  return parseDatabaseTarget(sql, CREATE_DATABASE_RE);
}

export function parseDropDatabase(sql: string): DatabaseTarget | null {
  return parseDatabaseTarget(sql, DROP_DATABASE_RE);
}

function checkMetaCommands(sql: string, dialect: EngineDialect): string | null {
  const trimmed = stripLeadingComments(sql).trim();
  if (trimmed.startsWith("\\") && !trimmed.startsWith("\\*")) {
    const cmd = (trimmed.split(/\s+/)[0] ?? "").toLowerCase().replace(/;+$/, "");
    if (dialect === "postgres") {
      if (cmd === "\\c" || cmd === "\\connect") return null;
      return `psql meta-command "${cmd}" is not supported here. Use standard PostgreSQL queries or \\c <database>.`;
    }
    return `Meta-command "${cmd}" is only supported in PostgreSQL. Use USE <database> instead.`;
  }
  if (dialect === "sqlite" && trimmed.startsWith(".")) {
    const cmd = trimmed.split(/\s+/)[0];
    return `SQLite dot-command "${cmd}" is not valid SQL. Use standard queries (e.g. SELECT name FROM sqlite_master WHERE type = 'table').`;
  }
  return null;
}

function scanQuotedOrCommentEnd(
  text: string,
  start: number,
  dialect: EngineDialect,
): { end: number; isComment: boolean } | null {
  const char = text[start] ?? "";
  const next = text[start + 1] ?? "";
  const len = text.length;

  if (char === "-" && next === "-") {
    const nl = text.indexOf("\n", start + 2);
    return { end: nl === -1 ? len : nl + 1, isComment: true };
  }
  if (char === "/" && next === "*") {
    const close = text.indexOf("*/", start + 2);
    return { end: close === -1 ? len : close + 2, isComment: true };
  }
  if (dialect === "postgres" && char === "$") {
    const match = /^\$([a-zA-Z0-9_]*)\$/.exec(text.slice(start));
    if (match !== null) {
      const tag = match[0];
      const close = text.indexOf(tag, start + tag.length);
      return {
        end: close === -1 ? len : close + tag.length,
        isComment: false,
      };
    }
  }
  if (char === "'" || char === '"') {
    let i = start + 1;
    while (i < len) {
      if (dialect === "mysql" && char === "'" && text[i] === "\\" && i + 1 < len) {
        i += 2;
        continue;
      }
      if (text[i] === char) {
        if (text[i + 1] === char) {
          i += 2;
          continue;
        }
        return { end: i + 1, isComment: false };
      }
      i += 1;
    }
    return { end: len, isComment: false };
  }
  if (char === "`") {
    const close = text.indexOf("`", start + 1);
    return { end: close === -1 ? len : close + 1, isComment: false };
  }
  if (dialect === "tsql" && char === "[") {
    let i = start + 1;
    while (i < len) {
      if (text[i] === "]") {
        if (text[i + 1] === "]") {
          i += 2;
          continue;
        }
        return { end: i + 1, isComment: false };
      }
      i += 1;
    }
    return { end: len, isComment: false };
  }
  return null;
}

export function stripSqlStringsAndComments(
  sql: string,
  dialect: EngineDialect,
): string {
  let out = "";
  let i = 0;
  while (i < sql.length) {
    const token = scanQuotedOrCommentEnd(sql, i, dialect);
    if (token !== null) {
      out += " ";
      i = token.end;
      continue;
    }
    out += sql[i];
    i += 1;
  }
  return out;
}

function splitSqlServerControlStatements(batch: string): string[] {
  const parts: string[] = [];
  let buffer = "";
  let i = 0;
  const len = batch.length;
  let atStatementStart = true;

  const flushBuffer = (): void => {
    const trimmed = buffer.trim();
    if (trimmed.length > 0 && stripLeadingComments(trimmed).trim().length > 0) {
      parts.push(trimmed);
    }
    buffer = "";
  };

  while (i < len) {
    const token = scanQuotedOrCommentEnd(batch, i, "tsql");
    if (token !== null) {
      if (!token.isComment) atStatementStart = false;
      buffer += batch.slice(i, token.end);
      i = token.end;
      continue;
    }

    const char = batch[i] ?? "";
    if (char === ";") {
      buffer += ";";
      i += 1;
      const upcoming = batch.slice(skipWhitespaceAndComments(batch, i));
      if (TSQL_CONTROL_RE.test(upcoming)) {
        flushBuffer();
      }
      atStatementStart = true;
      continue;
    }

    if (/\s/.test(char)) {
      buffer += char;
      i += 1;
      continue;
    }

    if (atStatementStart) {
      const match = TSQL_CONTROL_RE.exec(batch.slice(i));
      if (match !== null) {
        flushBuffer();
        const cleaned = (match[1] ?? "").replace(/;\s*$/, "").trim();
        if (cleaned.length > 0) parts.push(cleaned);
        i += match[0].length;
        atStatementStart = true;
        continue;
      }
    }

    atStatementStart = false;
    buffer += char;
    i += 1;
  }

  flushBuffer();
  return parts;
}

function splitSqlServerBatches(
  sql: string,
  expandControl: (batch: string) => string[],
): string[] {
  const lines = sql.split(/\r?\n/);
  const batches: string[] = [];
  let current: string[] = [];

  const flush = (count: number): void => {
    const text = current.join("\n").trim();
    current = [];
    if (text.length === 0) return;
    const expanded = expandControl(text);
    for (let i = 0; i < count; i += 1) {
      batches.push(...expanded);
    }
  };

  for (const line of lines) {
    const match = /^\s*GO\s*(\d+)?\s*;?\s*$/i.exec(line);
    if (match !== null) {
      flush(match[1] ? Math.max(1, parseInt(match[1], 10)) : 1);
      continue;
    }
    current.push(line);
  }
  flush(1);
  return batches;
}

function splitMySqlWithDelimiter(sql: string): string[] {
  const statements: string[] = [];
  const lines = sql.split(/\r?\n/);
  let currentDelimiter = ";";
  let currentBuffer = "";

  const flushBuffer = (): void => {
    const trimmed = currentBuffer.trim();
    currentBuffer = "";
    if (trimmed.length === 0) return;
    if (currentDelimiter === ";") {
      statements.push(...splitStandardStatements(trimmed, "mysql"));
    } else {
      statements.push(trimmed);
    }
  };

  for (const line of lines) {
    const delimMatch = /^\s*DELIMITER\s+(\S+)\s*$/i.exec(line);
    if (delimMatch?.[1]) {
      flushBuffer();
      currentDelimiter = delimMatch[1];
      continue;
    }

    currentBuffer += (currentBuffer.length > 0 ? "\n" : "") + line;
    if (currentDelimiter !== ";") {
      const trimmed = currentBuffer.trim();
      if (trimmed.endsWith(currentDelimiter)) {
        const cut = trimmed
          .slice(0, trimmed.length - currentDelimiter.length)
          .trim();
        if (cut.length > 0) statements.push(cut);
        currentBuffer = "";
      }
    }
  }

  flushBuffer();
  return statements;
}

function splitStandardStatements(
  sql: string,
  dialect: EngineDialect,
): string[] {
  const statements: string[] = [];
  let current = "";
  let triggerBlockDepth = 0;
  let isTriggerStatement = false;
  const len = sql.length;
  let i = 0;

  while (i < len) {
    const token = scanQuotedOrCommentEnd(sql, i, dialect);
    if (token !== null) {
      current += sql.slice(i, token.end);
      i = token.end;
      continue;
    }

    const char = sql[i] ?? "";
    if (char === "\\") {
      const lastNl = current.lastIndexOf("\n");
      const linePrefix = lastNl === -1 ? current : current.slice(lastNl + 1);
      if (linePrefix.trim().length === 0) {
        const beforeMeta = current.trim();
        if (
          beforeMeta.length > 0 &&
          stripLeadingComments(beforeMeta).trim().length > 0
        ) {
          statements.push(beforeMeta);
        }
        const nl = sql.indexOf("\n", i);
        const lineEnd = nl === -1 ? len : nl;
        const metaLine = sql.slice(i, lineEnd).trim().replace(/;+\s*$/, "");
        if (metaLine.length > 0) statements.push(metaLine);
        current = "";
        isTriggerStatement = false;
        triggerBlockDepth = 0;
        i = nl === -1 ? len : nl + 1;
        continue;
      }
    }

    if (dialect === "sqlite") {
      const prevCh = i > 0 ? sql[i - 1]! : "";
      if (!/[A-Za-z0-9_]/.test(prevCh)) {
        const peek = sql.slice(i, i + 32);
        if (/^CREATE\s+(?:TEMP\s+|TEMPORARY\s+)?TRIGGER\b/i.test(peek)) {
          isTriggerStatement = true;
        } else if (isTriggerStatement) {
          if (/^BEGIN\b/i.test(peek)) {
            triggerBlockDepth += 1;
          } else if (/^END\b/i.test(peek)) {
            triggerBlockDepth = Math.max(0, triggerBlockDepth - 1);
          }
        }
      }
    }

    if (char === ";") {
      if (isTriggerStatement && triggerBlockDepth > 0) {
        current += char;
        i += 1;
        continue;
      }
      const trimmed = current.trim();
      if (trimmed.length > 0) statements.push(trimmed);
      current = "";
      isTriggerStatement = false;
      triggerBlockDepth = 0;
      i += 1;
      continue;
    }

    current += char;
    i += 1;
  }

  const trimmed = current.trim();
  if (trimmed.length > 0) statements.push(trimmed);
  return statements;
}

function collectDialectStatements(sql: string, dialect: EngineDialect): string[] {
  if (dialect === "tsql") {
    return splitSqlServerBatches(sql, splitSqlServerControlStatements);
  }
  if (dialect === "mysql" && /\bDELIMITER\b/i.test(sql)) {
    return splitMySqlWithDelimiter(sql);
  }
  return splitStandardStatements(sql, dialect);
}

export function splitScript(
  sql: string,
  dialect: EngineDialect,
): SplitResult {
  const statements = collectDialectStatements(sql, dialect);
  for (const statement of statements) {
    const metaError = checkMetaCommands(statement, dialect);
    if (metaError !== null) {
      return { statements: [], error: metaError };
    }
  }
  return { statements };
}

export function extractStatementPreviews(
  sql: string,
  dialect: EngineDialect,
): string[] {
  const statements =
    dialect === "tsql"
      ? splitSqlServerBatches(sql, (batch) =>
          splitSqlServerControlStatements(batch).flatMap((part) =>
            splitStandardStatements(part, "tsql"),
          ),
        )
      : collectDialectStatements(sql, dialect);

  return statements
    .map((stmt) => stmt.replace(/\s+/g, " ").trim())
    .filter((stmt) => stmt.length > 0 && stripLeadingComments(stmt).trim().length > 0);
}

export function assertReadOnlySql(rawSql: string, dialect: EngineDialect): void {
  const split = splitScript(rawSql, dialect);
  if (split.error) {
    throw new Error(split.error);
  }
  if (split.statements.length === 0) {
    throw new Error("SQL query is empty.");
  }
  for (const stmt of split.statements) {
    const head = stripLeadingComments(stmt).trim().toUpperCase();
    const cleaned = stripSqlStringsAndComments(stmt, dialect);
    const allowedStart =
      /^(SELECT|WITH|VALUES|SHOW|PRAGMA|EXPLAIN|DESCRIBE|DESC)\b/.test(head);
    const hasMutation =
      /\b(INSERT|UPDATE|DELETE|DROP|ALTER|CREATE|TRUNCATE|REPLACE|MERGE|GRANT|REVOKE|ATTACH|DETACH|VACUUM|COPY|INTO\s+OUTFILE)\b/i.test(
        cleaned,
      );
    if (!allowedStart || hasMutation) {
      throw new Error(
        "Only read-only SELECT, WITH, PRAGMA, SHOW, and EXPLAIN queries are allowed from assistant tools.",
      );
    }
  }
}
