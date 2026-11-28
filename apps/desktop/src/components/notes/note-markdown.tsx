"use client";

import { Check, Copy } from "lucide-react";
import type { EngineDialect } from "@/shared/engines";
import { dialectLabel } from "@/lib/sql-editor";
import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from "@logixzen/ui/components/ui/tooltip";
import { cn } from "@logixzen/ui/lib/utils";

export type NoteMarkdownBlock =
  | { kind: "heading"; level: 1 | 2 | 3; text: string }
  | { kind: "code"; lang: string; text: string }
  | { kind: "table"; header: string[]; rows: string[][] }
  | { kind: "list"; ordered: boolean; items: string[] }
  | { kind: "rule" }
  | { kind: "text"; text: string };

interface Token {
  text: string;
  className: string;
}

const CODE_FENCE = /^```(\w*)\n?/;

const KEYWORDS = new Set([
  "select",
  "from",
  "where",
  "and",
  "or",
  "not",
  "in",
  "as",
  "on",
  "join",
  "left",
  "right",
  "inner",
  "outer",
  "full",
  "cross",
  "group",
  "by",
  "order",
  "having",
  "limit",
  "offset",
  "fetch",
  "top",
  "insert",
  "into",
  "values",
  "update",
  "set",
  "delete",
  "create",
  "database",
  "use",
  "table",
  "primary",
  "key",
  "foreign",
  "references",
  "unique",
  "index",
  "view",
  "with",
  "union",
  "all",
  "distinct",
  "case",
  "when",
  "then",
  "else",
  "end",
  "null",
  "is",
  "like",
  "ilike",
  "between",
  "exists",
  "asc",
  "desc",
  "constraint",
  "check",
  "default",
  "alter",
  "drop",
  "add",
  "column",
  "cascade",
  "returning",
  "over",
  "partition",
]);

export function splitNoteBlocks(content: string): NoteMarkdownBlock[] {
  const paragraphs = content.split(/\n\n+/);
  const blocks: NoteMarkdownBlock[] = [];

  for (const paragraph of paragraphs) {
    const trimmed = paragraph.trim();
    if (trimmed.length === 0) continue;

    if (trimmed.startsWith("```")) {
      const fence = CODE_FENCE.exec(trimmed);
      const body = trimmed.replace(/^```\w*\n?/, "").replace(/```\s*$/, "");
      blocks.push({ kind: "code", lang: fence?.[1] ?? "", text: body });
      continue;
    }

    if (/^#{1,3}\s/.test(trimmed)) {
      const level = (trimmed.match(/^#+/)?.[0].length ?? 1) as 1 | 2 | 3;
      blocks.push({
        kind: "heading",
        level,
        text: trimmed.replace(/^#+\s*/, ""),
      });
      continue;
    }

    if (/^\|.*\|$/.test(trimmed)) {
      const lines = trimmed
        .split("\n")
        .filter((line) => line.trim().length > 0);
      const parseRow = (line: string): string[] =>
        line
          .trim()
          .replace(/^\||\|$/g, "")
          .split("|")
          .map((cell) => cell.trim());
      const header = parseRow(lines[0] ?? "");
      const rows = lines
        .slice(1)
        .filter((line) => !/^\|[\s:|-]+\|?$/.test(line))
        .map(parseRow);
      blocks.push({ kind: "table", header, rows });
      continue;
    }

    if (
      /^[-*]\s/m.test(trimmed) &&
      trimmed.split("\n").every((line) => /^[-*]\s/.test(line.trim()))
    ) {
      blocks.push({
        kind: "list",
        ordered: false,
        items: trimmed
          .split("\n")
          .map((line) => line.trim().replace(/^[-*]\s*/, "")),
      });
      continue;
    }

    if (
      /^\d+\.\s/m.test(trimmed) &&
      trimmed.split("\n").every((line) => /^\d+\.\s/.test(line.trim()))
    ) {
      blocks.push({
        kind: "list",
        ordered: true,
        items: trimmed
          .split("\n")
          .map((line) => line.trim().replace(/^\d+\.\s*/, "")),
      });
      continue;
    }

    if (/^(-{3,}|_{3,})$/.test(trimmed)) {
      blocks.push({ kind: "rule" });
      continue;
    }

    blocks.push({ kind: "text", text: trimmed });
  }

  return blocks;
}

export function noteSnippet(content: string): string {
  for (const paragraph of content.split(/\n\n+/)) {
    const line = paragraph.trim().split("\n")[0]?.trim() ?? "";
    if (line.startsWith("#") || line.startsWith("```") || line.startsWith("|"))
      continue;
    return line.replace(/[*`]/g, "").slice(0, 160);
  }
  return "";
}

export function NoteBlock({
  block,
  activeDialect,
  copied,
  onCopy,
}: {
  block: NoteMarkdownBlock;
  activeDialect: EngineDialect;
  copied: boolean;
  onCopy: () => void;
}): React.ReactElement {
  switch (block.kind) {
    case "heading":
      return (
        <h2
          className={cn(
            "font-semibold tracking-[-0.01em] text-foreground",
            block.level === 1 && "text-[17px]",
            block.level === 2 && "pt-2 text-[15px]",
            block.level === 3 &&
              "text-[13px] uppercase tracking-wider text-muted",
          )}
        >
          {block.text}
        </h2>
      );
    case "code":
      return (
        <CodeBlock
          code={block.text}
          lang={block.lang}
          activeDialect={activeDialect}
          copied={copied}
          onCopy={onCopy}
        />
      );
    case "table":
      return (
        <div className="overflow-x-auto border border-border">
          <table className="w-full text-[12px]">
            <thead>
              <tr className="border-b border-border bg-surface-alt">
                {block.header.map((cell, index) => (
                  <th
                    key={index}
                    className="px-3 py-1.5 text-left font-mono text-[11px] font-semibold text-foreground/90"
                  >
                    <InlineText text={cell} />
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {block.rows.map((row, rowIndex) => (
                <tr
                  key={rowIndex}
                  className="border-b border-border/50 last:border-0"
                >
                  {row.map((cell, cellIndex) => (
                    <td
                      key={cellIndex}
                      className="px-3 py-1.5 align-top text-muted"
                    >
                      <InlineText text={cell} />
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      );
    case "list":
      return block.ordered ? (
        <ol className="flex flex-col gap-1.5 pl-1 text-[12.5px] leading-relaxed text-muted">
          {block.items.map((item, index) => (
            <li key={index} className="flex gap-2.5">
              <span className="numeric shrink-0 font-mono text-[11px] text-primary">
                {index + 1}.
              </span>
              <span className="min-w-0">
                <InlineText text={item} />
              </span>
            </li>
          ))}
        </ol>
      ) : (
        <ul className="flex flex-col gap-1.5 pl-1 text-[12.5px] leading-relaxed text-muted">
          {block.items.map((item, index) => (
            <li key={index} className="flex gap-2.5">
              <span
                className="mt-[7px] size-1 shrink-0 bg-primary"
                aria-hidden="true"
              />
              <span className="min-w-0">
                <InlineText text={item} />
              </span>
            </li>
          ))}
        </ul>
      );
    case "rule":
      return <hr className="border-border" />;
    case "text":
      return (
        <p className="text-[12.5px] leading-[1.75] text-muted">
          <InlineText text={block.text} />
        </p>
      );
  }
}

function CodeBlock({
  code,
  lang,
  activeDialect,
  copied,
  onCopy,
}: {
  code: string;
  lang: string;
  activeDialect: EngineDialect;
  copied: boolean;
  onCopy: () => void;
}): React.ReactElement {
  const badge = lang.trim()
    ? lang.toUpperCase()
    : dialectLabel(activeDialect).toUpperCase();
  const isSqlLike =
    lang === "" ||
    /^(sql|sqlite|postgres|postgresql|mysql|tsql|mssql)$/i.test(lang);
  return (
    <div className="overflow-hidden border border-border bg-editor">
      <div className="flex h-7 items-center justify-between border-b border-border bg-surface px-2">
        <span className="flex items-center gap-1.5 font-mono text-[9.5px] uppercase tracking-wider text-muted-dim">
          <span className="size-1.5 bg-primary" aria-hidden="true" />
          {badge}
        </span>
        <Tooltip>
          <TooltipTrigger asChild>
            <button
              type="button"
              aria-label={copied ? "Copied" : "Copy code"}
              onClick={onCopy}
              className="flex items-center gap-1 px-1.5 text-[10px] text-muted-dim transition-colors hover:text-foreground"
            >
              {copied ? (
                <Check className="size-3 text-success" />
              ) : (
                <Copy className="size-3" />
              )}
              {copied ? "Copied" : "Copy"}
            </button>
          </TooltipTrigger>
          <TooltipContent>Copy snippet to clipboard</TooltipContent>
        </Tooltip>
      </div>
      <pre className="overflow-x-auto p-3 font-mono text-[11.5px] leading-relaxed">
        <code>
          {isSqlLike
            ? highlightSql(code).map((token, index) => (
                <span key={index} className={token.className}>
                  {token.text}
                </span>
              ))
            : code}
        </code>
      </pre>
    </div>
  );
}

function highlightSql(code: string): Token[] {
  const tokens: Token[] = [];
  const pattern =
    /(--[^\n]*|\/\*[\s\S]*?\*\/)|('(?:[^']|'')*')|(\b\d+(?:\.\d+)?\b)|(\b[A-Za-z_][\w]*)|([(),;*+=<>!]+)/g;
  let last = 0;
  for (const match of code.matchAll(pattern)) {
    const index = match.index ?? 0;
    if (index > last)
      tokens.push({ text: code.slice(last, index), className: "" });
    const [full, comment, string, number, word, operator] = match;
    if (comment !== undefined) {
      tokens.push({ text: full, className: "text-muted-dim italic" });
    } else if (string !== undefined) {
      tokens.push({ text: full, className: "text-success" });
    } else if (number !== undefined) {
      tokens.push({ text: full, className: "text-warning" });
    } else if (word !== undefined) {
      tokens.push({
        text: full,
        className: KEYWORDS.has(word.toLowerCase())
          ? "font-semibold text-primary uppercase"
          : "",
      });
    } else if (operator !== undefined) {
      tokens.push({ text: full, className: "text-foreground" });
    }
    last = index + full.length;
  }
  if (last < code.length)
    tokens.push({ text: code.slice(last), className: "" });
  return tokens;
}

function InlineText({ text }: { text: string }): React.ReactElement {
  const parts = text
    .split(/(\*\*[^*]+\*\*|`[^`]+`)/g)
    .filter((part) => part.length > 0);
  return (
    <>
      {parts.map((part, index) => {
        if (part.startsWith("**") && part.endsWith("**")) {
          return (
            <strong key={index} className="font-semibold text-foreground">
              {part.slice(2, -2)}
            </strong>
          );
        }
        if (part.startsWith("`") && part.endsWith("`")) {
          return (
            <code
              key={index}
              className="border border-border bg-surface-alt px-1 font-mono text-[11px] text-primary"
            >
              {part.slice(1, -1)}
            </code>
          );
        }
        return <span key={index}>{part}</span>;
      })}
    </>
  );
}
