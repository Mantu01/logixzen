export interface Statement {
  sql: string;
  index: number;
}

export function splitBatches(sql: string): string[][] {
  const lines = sql.split(/\r?\n/);
  const batches: string[][] = [];
  let current: string[] = [];

  const flush = (count: number): void => {
    if (current.length === 0) return;
    const copy = current.slice();
    current = [];
    for (let i = 0; i < count; i += 1) batches.push(copy);
  };

  for (const line of lines) {
    const match = /^\s*GO\s*(\d+)?\s*;?\s*$/i.exec(line);
    if (match !== null) {
      flush(Number(match[1] ?? "1"));
      continue;
    }
    current.push(line);
  }
  flush(1);
  return batches;
}

export function splitSqlStatements(sql: string): Statement[] {
  const statements: Statement[] = [];
  let current = "";
  let single = false;
  let double = false;
  let lineComment = false;
  let blockComment = false;

  for (let i = 0; i < sql.length; i += 1) {
    const char = sql[i] ?? "";
    const next = sql[i + 1];

    if (lineComment) {
      current += char;
      if (char === "\n") {
        lineComment = false;
      }
      continue;
    }
    if (blockComment) {
      current += char;
      if (char === "*" && next === "/") {
        current += "/";
        i += 1;
        blockComment = false;
      }
      continue;
    }
    if (single) {
      current += char;
      if (char === "'" && next === "'") {
        current += "'";
        i += 1;
      } else if (char === "'") {
        single = false;
      }
      continue;
    }
    if (double) {
      current += char;
      if (char === '"' && next === '"') {
        current += '"';
        i += 1;
      } else if (char === '"') {
        double = false;
      }
      continue;
    }

    if (char === "-" && next === "-") {
      lineComment = true;
      current += "--";
      i += 1;
      continue;
    }
    if (char === "/" && next === "*") {
      blockComment = true;
      current += "/*";
      i += 1;
      continue;
    }
    if (char === "'") {
      single = true;
      current += char;
      continue;
    }
    if (char === '"') {
      double = true;
      current += char;
      continue;
    }
    if (char === ";") {
      const trimmed = current.trim();
      if (trimmed.length > 0) {
        statements.push({ sql: trimmed, index: statements.length });
      }
      current = "";
      continue;
    }
    current += char;
  }

  const trimmed = current.trim();
  if (trimmed.length > 0) {
    statements.push({ sql: trimmed, index: statements.length });
  }

  return statements;
}

function unquoteIdentifier(name: string): string {
  let value = name.trim();
  if (value.length >= 2) {
    const first = value.charAt(0);
    const last = value.charAt(value.length - 1);
    const closing: Record<string, string> = {
      "[": "]",
      '"': '"',
      "`": "`",
      "'": "'",
    };
    if (closing[first] === last) value = value.slice(1, -1).trim();
  }
  return value;
}

export function stripLeadingComments(sql: string): string {
  let index = 0;
  const length = sql.length;

  while (index < length) {
    while (index < length && /\s/.test(sql[index] ?? "")) {
      index += 1;
    }
    if (sql[index] === "-" && sql[index + 1] === "-") {
      const newline = sql.indexOf("\n", index + 2);
      index = newline === -1 ? length : newline + 1;
      continue;
    }
    if (sql[index] === "/" && sql[index + 1] === "*") {
      const close = sql.indexOf("*/", index + 2);
      index = close === -1 ? length : close + 2;
      continue;
    }
    break;
  }

  return sql.slice(index);
}

export function parseUseStatement(sql: string): string | null {
  const cleaned = stripLeadingComments(sql).trim().replace(/;+\s*$/, "");
  const match = /^USE\s+((?:\[[^\]]+\])|(?:"[^"]+")|(?:`[^`]+`)|(?:'[^']+')|[A-Za-z_][\w-]*)$/i.exec(
    cleaned,
  );
  if (match === null) return null;
  const name = unquoteIdentifier(match[1] ?? "");
  return name.length > 0 ? name : null;
}

export function parseConnectStatement(sql: string): string | null {
  const cleaned = stripLeadingComments(sql).trim().replace(/;+\s*$/, "");
  const match =
    /^\\c(?:onnect)?\s+((?:\[[^\]]+\])|(?:"[^"]+")|(?:`[^`]+`)|(?:'[^']+')|[A-Za-z_][\w-]*)$/i.exec(
      cleaned,
    );
  if (match === null) return null;
  const name = unquoteIdentifier(match[1] ?? "");
  return name.length > 0 ? name : null;
}

export interface DatabaseTarget {
  name: string;
  ifClause: boolean;
  tail: string;
}

const CREATE_DATABASE =
  /^CREATE\s+DATABASE\s+(IF\s+NOT\s+EXISTS\s+)?((?:\[[^\]]+\])|(?:"[^"]+")|(?:`[^`]+`)|(?:'[^']+')|[A-Za-z_][\w-]*)(?:\s+([\s\S]*))?$/i;
const DROP_DATABASE =
  /^DROP\s+DATABASE\s+(IF\s+EXISTS\s+)?((?:\[[^\]]+\])|(?:"[^"]+")|(?:`[^`]+`)|(?:'[^']+')|[A-Za-z_][\w-]*)(?:\s+([\s\S]*))?$/i;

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
  return parseDatabaseTarget(sql, CREATE_DATABASE);
}

export function parseDropDatabase(sql: string): DatabaseTarget | null {
  return parseDatabaseTarget(sql, DROP_DATABASE);
}

export interface PreparedDatabaseScript {
  createStatement: string;
  target: DatabaseTarget;
  executionSql: string;
  setupSql: string;
}

function splitBatchForDialog(batch: string, splitControlNoSemicolon: boolean): string[] {
  const parts: string[] = [];
  let current = "";
  let inSingle = false;
  let inDouble = false;
  let inBacktick = false;
  let inBrackets = false;
  let inLineComment = false;
  let inBlockComment = false;

  const pushCurrent = (): void => {
    const trimmed = current.trim();
    if (trimmed.length > 0 && stripLeadingComments(trimmed).trim().length > 0) {
      parts.push(trimmed);
    }
    current = "";
  };

  for (let i = 0; i < batch.length; i += 1) {
    const char = batch[i] ?? "";
    const next = batch[i + 1] ?? "";

    if (inLineComment) {
      current += char;
      if (char === "\n") inLineComment = false;
      continue;
    }
    if (inBlockComment) {
      current += char;
      if (char === "*" && next === "/") {
        current += "/";
        i += 1;
        inBlockComment = false;
      }
      continue;
    }
    if (inSingle) {
      current += char;
      if (char === "'" && next === "'") {
        current += "'";
        i += 1;
      } else if (char === "'") {
        inSingle = false;
      }
      continue;
    }
    if (inDouble) {
      current += char;
      if (char === '"' && next === '"') {
        current += '"';
        i += 1;
      } else if (char === '"') {
        inDouble = false;
      }
      continue;
    }
    if (inBacktick) {
      current += char;
      if (char === "`") inBacktick = false;
      continue;
    }
    if (inBrackets) {
      current += char;
      if (char === "]" && next === "]") {
        current += "]";
        i += 1;
      } else if (char === "]") {
        inBrackets = false;
      }
      continue;
    }

    if (char === "-" && next === "-") {
      inLineComment = true;
      current += "--";
      i += 1;
      continue;
    }
    if (char === "/" && next === "*") {
      inBlockComment = true;
      current += "/*";
      i += 1;
      continue;
    }
    if (char === "'") {
      inSingle = true;
      current += char;
      continue;
    }
    if (char === '"') {
      inDouble = true;
      current += char;
      continue;
    }
    if (char === "`") {
      inBacktick = true;
      current += char;
      continue;
    }
    if (char === "[") {
      inBrackets = true;
      current += char;
      continue;
    }

    if (char === "\\") {
      const lastNl = current.lastIndexOf("\n");
      const prefix = lastNl === -1 ? current : current.slice(lastNl + 1);
      if (prefix.trim().length === 0) {
        pushCurrent();
        const nl = batch.indexOf("\n", i);
        const end = nl === -1 ? batch.length : nl;
        const meta = batch.slice(i, end).trim().replace(/;+\s*$/, "");
        if (meta.length > 0) parts.push(meta);
        i = end;
        continue;
      }
    }

    if (splitControlNoSemicolon && stripLeadingComments(current).trim().length === 0) {
      const slice = batch.slice(i);
      const ctrl = /^(CREATE\s+DATABASE\b[^;\n]*|USE\s+(?:\[[^\]]+\]|"[^"]+"|`[^`]+`|'[^']+'|[A-Za-z_][\w-]*))/i.exec(
        slice,
      );
      if (ctrl !== null) {
        const stmt = ctrl[1]!.trim();
        if (stmt.length > 0) parts.push(stmt);
        i += ctrl[0].length - 1;
        current = "";
        continue;
      }
    }

    if (char === ";") {
      pushCurrent();
      continue;
    }

    current += char;
  }

  pushCurrent();
  return parts;
}

export function prepareDatabaseScript(
  sql: string,
  dialect: "sqlite" | "postgres" | "mysql" | "tsql",
): PreparedDatabaseScript | null {
  const rawBatches =
    dialect === "tsql" ? splitBatches(sql).map((b) => b.join("\n")) : [sql];

  let createStatement: string | null = null;
  let target: DatabaseTarget | null = null;
  const execBatches: string[] = [];
  const setupStatements: string[] = [];

  for (const rawBatch of rawBatches) {
    const stmts = splitBatchForDialog(rawBatch, dialect === "tsql");
    const keptForExec: string[] = [];
    for (const stmt of stmts) {
      const created = parseCreateDatabase(stmt);
      if (created !== null && createStatement === null) {
        createStatement = stmt;
        target = created;
        continue;
      }
      if (created === null) {
        keptForExec.push(stmt);
      }
      if (
        created === null &&
        parseUseStatement(stmt) === null &&
        parseConnectStatement(stmt) === null
      ) {
        setupStatements.push(stmt);
      }
    }
    if (keptForExec.length > 0) {
      execBatches.push(
        keptForExec
          .map((item) =>
            item.trim().startsWith("\\") ? item : `${item};`,
          )
          .join("\n"),
      );
    }
  }

  if (createStatement === null || target === null) return null;

  const executionSql =
    dialect === "tsql" ? execBatches.join("\nGO\n") : execBatches.join("\n");

  return {
    createStatement,
    target,
    executionSql: executionSql.trim(),
    setupSql: setupStatements.join(";\n"),
  };
}

export function extractStatementPreviews(
  sql: string,
  dialect: "sqlite" | "postgres" | "mysql" | "tsql",
): string[] {
  const rawBatches =
    dialect === "tsql" ? splitBatches(sql).map((b) => b.join("\n")) : [sql];
  const previews: string[] = [];
  for (const rawBatch of rawBatches) {
    for (const stmt of splitBatchForDialog(rawBatch, dialect === "tsql")) {
      previews.push(stmt.replace(/\s+/g, " ").trim());
    }
  }
  return previews;
}
