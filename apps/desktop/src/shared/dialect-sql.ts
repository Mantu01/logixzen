import type { EngineDialect } from "./engines";

const DIALECT_LABELS: Record<EngineDialect, string> = {
  postgres: "PostgreSQL",
  mysql: "MySQL",
  tsql: "T-SQL",
  sqlite: "SQLite",
};

export function dialectLabel(dialect: EngineDialect): string {
  return DIALECT_LABELS[dialect] ?? "SQLite";
}

export function looksLikeSqliteSchema(sql: string): boolean {
  return /\bINTEGER\s+PRIMARY\s+KEY\b/i.test(sql) ||
    /\bAUTOINCREMENT\b/i.test(sql) ||
    /\(\s*(?:datetime|date)\(\s*'now'\s*\)\s*\)/i.test(sql) ||
    /^\s*PRAGMA\b/im.test(sql);
}

export function resolveAdaptedSetupSql(
  setupSql: string,
  sourceDialect: EngineDialect | undefined,
  targetDialect: EngineDialect,
): string {
  const origin = sourceDialect ?? "sqlite";
  if (
    setupSql &&
    targetDialect !== origin &&
    (origin === "sqlite" || looksLikeSqliteSchema(setupSql))
  ) {
    return adaptSchemaSqlToDialect(setupSql, targetDialect);
  }
  return setupSql;
}

export function resolveQuestionSql(
  sql: string,
  dialects: Partial<Record<EngineDialect, string>> | undefined,
  targetDialect: EngineDialect,
): string {
  const override = dialects?.[targetDialect];
  if (override && override.trim().length > 0) {
    return override;
  }
  return targetDialect === "sqlite" ? sql : adaptReferenceSqlForDialect(sql, targetDialect);
}

function defaultExpr(kind: "timestamp" | "date", dialect: EngineDialect): string {
  if (dialect === "tsql") {
    return kind === "timestamp"
      ? "CONVERT(VARCHAR(19), GETDATE(), 120)"
      : "CONVERT(VARCHAR(10), GETDATE(), 120)";
  }
  if (dialect === "postgres") {
    return kind === "timestamp"
      ? "TO_CHAR(CURRENT_TIMESTAMP, 'YYYY-MM-DD HH24:MI:SS')"
      : "TO_CHAR(CURRENT_DATE, 'YYYY-MM-DD')";
  }
  if (dialect === "mysql") {
    return kind === "timestamp" ? "(CURRENT_TIMESTAMP)" : "(CURRENT_DATE)";
  }
  return kind === "timestamp" ? "(datetime('now'))" : "(date('now'))";
}

function runtimeExpr(kind: "timestamp" | "date", dialect: EngineDialect): string {
  if (dialect === "tsql") return defaultExpr(kind, "tsql");
  if (dialect === "postgres") return defaultExpr(kind, "postgres");
  if (dialect === "mysql") {
    return kind === "timestamp"
      ? "DATE_FORMAT(NOW(), '%Y-%m-%d %H:%i:%s')"
      : "DATE_FORMAT(CURDATE(), '%Y-%m-%d')";
  }
  return kind === "timestamp" ? "datetime('now')" : "date('now')";
}

function scanSingleQuoteEnd(text: string, openIndex: number): number {
  let i = openIndex + 1;
  while (i < text.length) {
    if (text[i] === "'") {
      if (text[i + 1] === "'") {
        i += 2;
        continue;
      }
      return i + 1;
    }
    i += 1;
  }
  return text.length;
}

function scanSingleQuoteStart(text: string, closeIndex: number): number {
  let i = closeIndex - 1;
  while (i >= 0) {
    if (text[i] === "'") {
      if (i > 0 && text[i - 1] === "'") {
        i -= 2;
        continue;
      }
      return i;
    }
    i -= 1;
  }
  return 0;
}

function scanCommentEnd(text: string, start: number): number | null {
  if (text[start] === "-" && text[start + 1] === "-") {
    const nl = text.indexOf("\n", start + 2);
    return nl === -1 ? text.length : nl + 1;
  }
  if (text[start] === "/" && text[start + 1] === "*") {
    const close = text.indexOf("*/", start + 2);
    return close === -1 ? text.length : close + 2;
  }
  return null;
}

function findMatchingParen(text: string, openIndex: number): number {
  let depth = 0;
  for (let i = openIndex; i < text.length; i += 1) {
    if (text[i] === "'") {
      i = scanSingleQuoteEnd(text, i) - 1;
      continue;
    }
    const commentEnd = scanCommentEnd(text, i);
    if (commentEnd !== null) {
      i = commentEnd - 1;
      continue;
    }
    if (text[i] === "(") depth += 1;
    else if (text[i] === ")") {
      depth -= 1;
      if (depth === 0) return i;
    }
  }
  return -1;
}

function splitTopLevelComma(text: string): string[] {
  const parts: string[] = [];
  let depth = 0;
  let start = 0;
  for (let i = 0; i < text.length; i += 1) {
    if (text[i] === "'") {
      i = scanSingleQuoteEnd(text, i) - 1;
      continue;
    }
    const commentEnd = scanCommentEnd(text, i);
    if (commentEnd !== null) {
      i = commentEnd - 1;
      continue;
    }
    if (text[i] === "(") depth += 1;
    else if (text[i] === ")" && depth > 0) depth -= 1;
    else if (text[i] === "," && depth === 0) {
      parts.push(text.slice(start, i));
      start = i + 1;
    }
  }
  parts.push(text.slice(start));
  return parts;
}

function adaptCreateTableBody(body: string, dialect: EngineDialect): string {
  return splitTopLevelComma(body)
    .map((segment) => {
      const trimmed = segment.trim();
      if (!trimmed || /^(PRIMARY\s+KEY|FOREIGN\s+KEY|UNIQUE|CHECK|CONSTRAINT)\b/i.test(trimmed)) {
        return segment;
      }

      let updated = segment
        .replace(/\bINTEGER\s+PRIMARY\s+KEY\s+AUTOINCREMENT\b/gi, "INT PRIMARY KEY")
        .replace(/\bAUTOINCREMENT\b/gi, "");

      if (/\b(date|datetime)\(\s*'now'\s*\)/i.test(updated)) {
        const dtType = dialect === "tsql" ? "NVARCHAR(64)" : dialect === "mysql" ? "VARCHAR(64)" : "TEXT";
        updated = updated
          .replace(/\bTEXT\b/gi, dtType)
          .replace(/\(\s*datetime\(\s*'now'\s*\)\s*\)/gi, defaultExpr("timestamp", dialect))
          .replace(/\(\s*date\(\s*'now'\s*\)\s*\)/gi, defaultExpr("date", dialect));
      } else {
        const constrained = /\b(PRIMARY\s+KEY|UNIQUE|DEFAULT|CHECK)\b/i.test(updated);
        if (dialect === "tsql") {
          updated = updated.replace(/\bTEXT\b/gi, constrained ? "NVARCHAR(255)" : "NVARCHAR(MAX)");
        } else if (constrained && (dialect === "mysql" || dialect === "postgres")) {
          updated = updated.replace(/\bTEXT\b/gi, "VARCHAR(255)");
        }
      }

      if (dialect === "mysql") {
        updated = updated.replace(
          /\bDEFAULT\s+CURRENT_TIMESTAMP\b(?!\s*\))/gi,
          "DEFAULT (CURRENT_TIMESTAMP)",
        );
      }

      if (dialect === "postgres") updated = updated.replace(/\bREAL\b/gi, "DOUBLE PRECISION");
      else if (dialect === "mysql") updated = updated.replace(/\bREAL\b/gi, "DOUBLE");
      else if (dialect === "tsql") updated = updated.replace(/\bREAL\b/gi, "FLOAT");

      return updated.replace(/\bINTEGER\b/gi, "INT");
    })
    .join(",");
}

export function adaptSchemaSqlToDialect(
  sql: string,
  targetDialect: EngineDialect,
): string {
  if (targetDialect === "sqlite") return sql;

  let output = sql.replace(/^\s*PRAGMA\b[^;]*;?\s*$/gim, "");
  if (targetDialect === "mysql") {
    output = output
      .replace(/\bINSERT\s+OR\s+IGNORE\s+INTO\b/gi, "INSERT IGNORE INTO")
      .replace(/\bINSERT\s+OR\s+REPLACE\s+INTO\b/gi, "REPLACE INTO");
  } else {
    output = output.replace(/\bINSERT\s+OR\s+IGNORE\s+INTO\b/gi, "INSERT INTO");
  }

  const createRegex = /CREATE\s+TABLE\s+(?:IF\s+NOT\s+EXISTS\s+)?(?:["`[]?([A-Za-z_][A-Za-z0-9_]*)["`\]]?)\s*\(/gi;
  let result = "";
  let cursor = 0;
  let match: RegExpExecArray | null;

  while ((match = createRegex.exec(output)) !== null) {
    result += output.slice(cursor, match.index);
    const tableName = match[1];
    const openParen = createRegex.lastIndex - 1;
    const closeParen = findMatchingParen(output, openParen);
    if (closeParen === -1) {
      return result + output.slice(match.index);
    }
    const adaptedBody = adaptCreateTableBody(output.slice(openParen + 1, closeParen), targetDialect);
    if (targetDialect === "tsql") {
      result += `IF OBJECT_ID(N'${tableName}', N'U') IS NULL\nCREATE TABLE [${tableName}] (${adaptedBody})`;
    } else if (targetDialect === "mysql") {
      result += `CREATE TABLE IF NOT EXISTS \`${tableName}\` (${adaptedBody})`;
    } else {
      result += `CREATE TABLE IF NOT EXISTS "${tableName}" (${adaptedBody})`;
    }
    cursor = closeParen + 1;
    createRegex.lastIndex = cursor;
  }

  return result + output.slice(cursor);
}

function mapOutsideStringsAndComments(
  sql: string,
  transform: (chunk: string) => string,
): string {
  const segments: string[] = [];
  let i = 0;
  let plainStart = 0;
  while (i < sql.length) {
    if (sql[i] === "'") {
      if (i > plainStart) segments.push(transform(sql.slice(plainStart, i)));
      const end = scanSingleQuoteEnd(sql, i);
      segments.push(sql.slice(i, end));
      i = end;
      plainStart = end;
      continue;
    }
    const commentEnd = scanCommentEnd(sql, i);
    if (commentEnd !== null) {
      if (i > plainStart) segments.push(transform(sql.slice(plainStart, i)));
      segments.push(sql.slice(i, commentEnd));
      i = commentEnd;
      plainStart = commentEnd;
      continue;
    }
    i += 1;
  }
  if (plainStart < sql.length) segments.push(transform(sql.slice(plainStart)));
  return segments.join("");
}

function findFirstConcatOperator(sql: string): number {
  for (let i = 0; i < sql.length - 1; i += 1) {
    if (sql[i] === "'") {
      i = scanSingleQuoteEnd(sql, i) - 1;
      continue;
    }
    const commentEnd = scanCommentEnd(sql, i);
    if (commentEnd !== null) {
      i = commentEnd - 1;
      continue;
    }
    if (sql[i] === "|" && sql[i + 1] === "|") return i;
  }
  return -1;
}

function scanLeftOperandStart(sql: string, opIndex: number): number {
  let i = opIndex - 1;
  while (i >= 0 && /\s/.test(sql[i]!)) i -= 1;
  while (i >= 0) {
    if (sql[i] === "'") {
      i = scanSingleQuoteStart(sql, i) - 1;
      continue;
    }
    if (sql[i] === ")") {
      let depth = 1;
      i -= 1;
      while (i >= 0 && depth > 0) {
        if (sql[i] === "'") {
          i = scanSingleQuoteStart(sql, i) - 1;
          continue;
        }
        if (sql[i] === ")") depth += 1;
        else if (sql[i] === "(") depth -= 1;
        i -= 1;
      }
      while (i >= 0 && /[A-Za-z0-9_.]/.test(sql[i]!)) i -= 1;
      continue;
    }
    if (/[A-Za-z0-9_.]/.test(sql[i]!)) {
      i -= 1;
      continue;
    }
    break;
  }
  return i + 1;
}

function scanRightOperandEnd(sql: string, afterOpIndex: number): number {
  let i = afterOpIndex;
  while (i < sql.length && /\s/.test(sql[i]!)) i += 1;
  while (i < sql.length) {
    if (sql[i] === "'") {
      i = scanSingleQuoteEnd(sql, i);
      continue;
    }
    if (sql[i] === "(") {
      const close = findMatchingParen(sql, i);
      i = close === -1 ? sql.length : close + 1;
      continue;
    }
    if (/[A-Za-z0-9_.]/.test(sql[i]!)) {
      i += 1;
      continue;
    }
    break;
  }
  return i;
}

function rewriteConcatToFunction(sql: string): string {
  let current = sql;
  for (let guard = 0; guard < 32; guard += 1) {
    const firstOp = findFirstConcatOperator(current);
    if (firstOp === -1) break;
    const spanStart = scanLeftOperandStart(current, firstOp);
    const terms: string[] = [current.slice(spanStart, firstOp).trim()];
    let cursor = firstOp;
    while (cursor !== -1) {
      const termEnd = scanRightOperandEnd(current, cursor + 2);
      terms.push(current.slice(cursor + 2, termEnd).trim());
      let next = termEnd;
      while (next < current.length && /\s/.test(current[next]!)) next += 1;
      if (current[next] === "|" && current[next + 1] === "|") {
        cursor = next;
      } else {
        current =
          current.slice(0, spanStart) +
          `CONCAT(${terms.join(", ")})` +
          current.slice(termEnd);
        break;
      }
    }
  }
  return current;
}

function replaceCallPattern(
  sql: string,
  pattern: RegExp,
  render: (openParen: number, closeParen: number) => string | null,
): string {
  let out = "";
  let cursor = 0;
  let match: RegExpExecArray | null;
  pattern.lastIndex = 0;
  while ((match = pattern.exec(sql)) !== null) {
    const openParen = pattern.lastIndex - 1;
    const closeParen = findMatchingParen(sql, openParen);
    if (closeParen === -1) break;
    const replacement = render(openParen, closeParen);
    if (replacement === null) continue;
    out += sql.slice(cursor, match.index) + replacement;
    cursor = closeParen + 1;
    pattern.lastIndex = cursor;
  }
  return out + sql.slice(cursor);
}

function replaceStrftime(sql: string, dialect: EngineDialect): string {
  return replaceCallPattern(sql, /\bstrftime\s*\(/gi, (openParen, closeParen) => {
    const args = splitTopLevelComma(sql.slice(openParen + 1, closeParen));
    if (args.length < 2) return null;
    const fmtMatch = /^\s*'([^']+)'\s*$/.exec(args[0]!);
    if (!fmtMatch) return null;
    const fmt = fmtMatch[1]!;
    const expr = args.slice(1).join(",").trim();
    if (dialect === "postgres") {
      const pgFmt = fmt
        .replace(/%Y/g, "YYYY")
        .replace(/%m/g, "MM")
        .replace(/%d/g, "DD")
        .replace(/%H/g, "HH24")
        .replace(/%M/g, "MI")
        .replace(/%S/g, "SS");
      return `TO_CHAR((${expr})::timestamp, '${pgFmt}')`;
    }
    if (dialect === "mysql") return `DATE_FORMAT(${expr}, '${fmt}')`;
    if (dialect === "tsql") {
      if (fmt === "%Y") return `CONVERT(VARCHAR(4), YEAR(TRY_CONVERT(DATE, ${expr})))`;
      if (fmt === "%m") return `RIGHT('0' + CONVERT(VARCHAR(2), MONTH(TRY_CONVERT(DATE, ${expr}))), 2)`;
      if (fmt === "%d") return `RIGHT('0' + CONVERT(VARCHAR(2), DAY(TRY_CONVERT(DATE, ${expr}))), 2)`;
      return `CONVERT(VARCHAR(10), TRY_CONVERT(DATE, ${expr}), 120)`;
    }
    return null;
  });
}

function replaceJulianDiff(sql: string, dialect: EngineDialect): string {
  let out = "";
  let cursor = 0;
  const re = /\bjulianday\s*\(/gi;
  let match: RegExpExecArray | null;
  while ((match = re.exec(sql)) !== null) {
    const leftClose = findMatchingParen(sql, re.lastIndex - 1);
    if (leftClose === -1) break;
    const afterLeft = sql.slice(leftClose + 1);
    const minusMatch = /^\s*-\s*julianday\s*\(/i.exec(afterLeft);
    if (!minusMatch) continue;
    const rightOpen = leftClose + 1 + minusMatch[0].length - 1;
    const rightClose = findMatchingParen(sql, rightOpen);
    if (rightClose === -1) break;
    const left = sql.slice(re.lastIndex, leftClose).trim();
    const right = sql.slice(rightOpen + 1, rightClose).trim();
    const replaced =
      dialect === "postgres"
        ? `((${left})::date - (${right})::date)`
        : dialect === "mysql"
          ? `DATEDIFF(${left}, ${right})`
          : dialect === "tsql"
            ? `DATEDIFF(DAY, TRY_CONVERT(DATE, ${right}), TRY_CONVERT(DATE, ${left}))`
            : null;
    if (replaced === null) continue;
    out += sql.slice(cursor, match.index) + replaced;
    cursor = rightClose + 1;
    re.lastIndex = cursor;
  }
  return out + sql.slice(cursor);
}

function replaceInstr(sql: string, dialect: EngineDialect): string {
  if (dialect !== "postgres" && dialect !== "tsql") return sql;
  return replaceCallPattern(sql, /\bINSTR\s*\(/gi, (openParen, closeParen) => {
    const args = splitTopLevelComma(sql.slice(openParen + 1, closeParen));
    if (args.length !== 2) return null;
    const haystack = args[0]!.trim();
    const needle = args[1]!.trim();
    return dialect === "postgres"
      ? `STRPOS(${haystack}, ${needle})`
      : `CHARINDEX(${needle}, ${haystack})`;
  });
}

function replaceSubstrForTsql(sql: string): string {
  return replaceCallPattern(sql, /\bSUBSTR(?:ING)?\s*\(/gi, (openParen, closeParen) => {
    const args = splitTopLevelComma(sql.slice(openParen + 1, closeParen));
    if (args.length === 2) {
      return `SUBSTRING(${args[0]!.trim()}, ${args[1]!.trim()}, 8000)`;
    }
    if (args.length === 3) {
      return `SUBSTRING(${args[0]!.trim()}, ${args[1]!.trim()}, ${args[2]!.trim()})`;
    }
    return null;
  });
}

function replaceRoundForPostgres(sql: string): string {
  return replaceCallPattern(sql, /\bROUND\s*\(/gi, (openParen, closeParen) => {
    const args = splitTopLevelComma(sql.slice(openParen + 1, closeParen));
    if (args.length !== 2) return null;
    const expr = args[0]!.trim();
    const scale = args[1]!.trim();
    if (/::\s*numeric\s*$/i.test(expr)) return null;
    return `ROUND((${expr})::numeric, ${scale})`;
  });
}

function replaceCastIntegerTruncation(sql: string, dialect: EngineDialect): string {
  if (dialect !== "postgres" && dialect !== "mysql") return sql;
  return replaceCallPattern(sql, /\bCAST\s*\(/gi, (openParen, closeParen) => {
    const body = sql.slice(openParen + 1, closeParen);
    const asMatch = /\s+AS\s+(?:INTEGER|INT)\s*$/i.exec(body);
    if (!asMatch) return null;
    const inner = body.slice(0, asMatch.index).trim();
    if (dialect === "postgres") {
      return `TRUNC((${inner})::numeric)::integer`;
    }
    return `CAST(TRUNCATE(${inner}, 0) AS SIGNED)`;
  });
}

function rewriteNullsOrdering(sql: string, dialect: EngineDialect): string {
  if (dialect !== "mysql" && dialect !== "tsql") return sql;
  return sql.replace(
    /([A-Za-z_][A-Za-z0-9_.]*)\s+(ASC|DESC)?\s*NULLS\s+(LAST|FIRST)\b/gi,
    (_full, expr: string, dir?: string, mode?: string) => {
      const sortDir = dir ? ` ${dir.toUpperCase()}` : "";
      const isLast = (mode ?? "").toUpperCase() === "LAST";
      if (dialect === "mysql") {
        return `(${expr} IS NULL) ${isLast ? "ASC" : "DESC"}, ${expr}${sortDir}`;
      }
      const nullWeight = isLast ? "CASE WHEN " + expr + " IS NULL THEN 1 ELSE 0 END ASC" : "CASE WHEN " + expr + " IS NULL THEN 0 ELSE 1 END ASC";
      return `${nullWeight}, ${expr}${sortDir}`;
    },
  );
}

function adaptTsqlLimit(sql: string): string {
  const limitOffsetMatch = /^([\s\S]*?)\s+LIMIT\s+(\d+)\s+OFFSET\s+(\d+)\s*;?\s*$/i.exec(sql);
  if (limitOffsetMatch) {
    const [, body, limit, offset] = limitOffsetMatch;
    return /\bORDER\s+BY\b/i.test(body!)
      ? `${body} OFFSET ${offset} ROWS FETCH NEXT ${limit} ROWS ONLY`
      : `${body} ORDER BY (SELECT NULL) OFFSET ${offset} ROWS FETCH NEXT ${limit} ROWS ONLY`;
  }

  const limitOnlyMatch = /^([\s\S]*?)\s+LIMIT\s+(\d+)\s*;?\s*$/i.exec(sql);
  if (limitOnlyMatch) {
    const [, body, limit] = limitOnlyMatch;
    return /\bORDER\s+BY\b/i.test(body!)
      ? `${body} OFFSET 0 ROWS FETCH NEXT ${limit} ROWS ONLY`
      : body!.replace(/^(\s*SELECT\s+(?:DISTINCT\s+)?)/i, `$1TOP ${limit} `);
  }
  return sql;
}

export function adaptReferenceSqlForDialect(
  sql: string,
  targetDialect: EngineDialect,
): string {
  if (targetDialect === "sqlite") return sql;

  let adapted = /\bCREATE\s+TABLE\b/i.test(sql)
    ? adaptSchemaSqlToDialect(sql, targetDialect)
    : sql;

  adapted = replaceJulianDiff(adapted, targetDialect);
  adapted = replaceStrftime(adapted, targetDialect);
  adapted = replaceInstr(adapted, targetDialect);
  if (targetDialect === "tsql") {
    adapted = replaceSubstrForTsql(adapted);
  }
  adapted = replaceCastIntegerTruncation(adapted, targetDialect);
  if (targetDialect === "postgres") {
    adapted = replaceRoundForPostgres(adapted);
  }

  adapted = adapted
    .replace(/\bdatetime\s*\(\s*'now'\s*\)/gi, runtimeExpr("timestamp", targetDialect))
    .replace(/\bdate\s*\(\s*'now'\s*\)/gi, runtimeExpr("date", targetDialect));

  adapted = mapOutsideStringsAndComments(adapted, (chunk) => {
    let part = chunk
      .replace(/\bIFNULL\s*\(/gi, "COALESCE(")
      .replace(/\bSUBSTR\s*\(/gi, "SUBSTRING(");
    part = rewriteNullsOrdering(part, targetDialect);
    if (targetDialect === "mysql") {
      part = part
        .replace(/\bAS\s+INTEGER\b/gi, "AS SIGNED")
        .replace(/\bAS\s+INT\b/gi, "AS SIGNED")
        .replace(/\bAS\s+TEXT\b/gi, "AS CHAR")
        .replace(/\bAS\s+REAL\b/gi, "AS DECIMAL(18,6)");
    } else if (targetDialect === "tsql") {
      part = part
        .replace(/\bLENGTH\s*\(/gi, "LEN(")
        .replace(/\bALTER\s+TABLE\s+([A-Za-z_][A-Za-z0-9_]*)\s+ADD\s+COLUMN\b/gi, "ALTER TABLE $1 ADD")
        .replace(/\bTEXT\b/gi, "NVARCHAR(MAX)")
        .replace(/\bAS\s+INTEGER\b/gi, "AS INT")
        .replace(/\bAS\s+REAL\b/gi, "AS FLOAT");
    } else if (targetDialect === "postgres") {
      part = part.replace(/\bAS\s+REAL\b/gi, "AS DOUBLE PRECISION");
    }
    return part;
  });

  if (targetDialect === "mysql") {
    return rewriteConcatToFunction(adapted);
  }
  if (targetDialect === "tsql") {
    return adaptTsqlLimit(rewriteConcatToFunction(adapted));
  }
  return adapted;
}
