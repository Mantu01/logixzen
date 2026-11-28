"use client";

import { useState } from "react";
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
  | { kind: "quote"; lines: string[] }
  | { kind: "rule" }
  | { kind: "text"; text: string };

interface Token {
  text: string;
  className: string;
}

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
  "intersect",
  "except",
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
  "rows",
  "range",
  "preceding",
  "following",
  "current",
  "row",
  "coalesce",
  "nullif",
  "count",
  "sum",
  "avg",
  "min",
  "max",
  "cast",
]);

function parseTableRow(line: string): string[] {
  return line
    .trim()
    .replace(/^\||(?<!\\)\|$/g, "")
    .split(/(?<!\\)\|/)
    .map((cell) => cell.replace(/\\\|/g, "|").trim());
}

function isTableSeparator(line: string): boolean {
  const trimmed = line.trim();
  return /^\|?[\s:|-]+\|?$/.test(trimmed) && trimmed.includes("-");
}

export function splitNoteBlocks(content: string): NoteMarkdownBlock[] {
  const normalized = content.replace(/\r\n/g, "\n");
  const lines = normalized.split("\n");
  const blocks: NoteMarkdownBlock[] = [];
  let index = 0;

  while (index < lines.length) {
    const line = lines[index] ?? "";
    const trimmed = line.trim();

    if (trimmed === "") {
      index += 1;
      continue;
    }

    if (trimmed.startsWith("```")) {
      const lang = trimmed.slice(3).trim();
      const bodyLines: string[] = [];
      index += 1;
      while (index < lines.length && !(lines[index] ?? "").trim().startsWith("```")) {
        bodyLines.push(lines[index] ?? "");
        index += 1;
      }
      if (index < lines.length) index += 1;
      blocks.push({ kind: "code", lang, text: bodyLines.join("\n") });
      continue;
    }

    const headingMatch = /^(#{1,3})\s+(.+)$/.exec(trimmed);
    if (headingMatch) {
      blocks.push({
        kind: "heading",
        level: headingMatch[1]!.length as 1 | 2 | 3,
        text: headingMatch[2]!.trim(),
      });
      index += 1;
      continue;
    }

    if (/^(-{3,}|_{3,})$/.test(trimmed)) {
      blocks.push({ kind: "rule" });
      index += 1;
      continue;
    }

    if (
      trimmed.startsWith("|") &&
      trimmed.includes("|") &&
      index + 1 < lines.length &&
      isTableSeparator(lines[index + 1] ?? "")
    ) {
      const header = parseTableRow(trimmed);
      index += 2;
      const rows: string[][] = [];
      while (index < lines.length) {
        const nextLine = (lines[index] ?? "").trim();
        if (!nextLine.startsWith("|") || !nextLine.includes("|")) break;
        rows.push(parseTableRow(nextLine));
        index += 1;
      }
      blocks.push({ kind: "table", header, rows });
      continue;
    }

    if (trimmed.startsWith(">")) {
      const quoteLines: string[] = [];
      while (index < lines.length && (lines[index] ?? "").trim().startsWith(">")) {
        quoteLines.push((lines[index] ?? "").trim().replace(/^>\s?/, ""));
        index += 1;
      }
      blocks.push({ kind: "quote", lines: quoteLines });
      continue;
    }

    if (/^[-*]\s+/.test(trimmed)) {
      const items: string[] = [];
      while (index < lines.length && /^[-*]\s+/.test((lines[index] ?? "").trim())) {
        items.push((lines[index] ?? "").trim().replace(/^[-*]\s+/, ""));
        index += 1;
      }
      blocks.push({ kind: "list", ordered: false, items });
      continue;
    }

    if (/^\d+\.\s+/.test(trimmed)) {
      const items: string[] = [];
      while (index < lines.length && /^\d+\.\s+/.test((lines[index] ?? "").trim())) {
        items.push((lines[index] ?? "").trim().replace(/^\d+\.\s+/, ""));
        index += 1;
      }
      blocks.push({ kind: "list", ordered: true, items });
      continue;
    }

    const paraLines: string[] = [];
    while (index < lines.length) {
      const next = (lines[index] ?? "").trim();
      if (
        next === "" ||
        next.startsWith("```") ||
        /^#{1,3}\s+/.test(next) ||
        /^(-{3,}|_{3,})$/.test(next) ||
        next.startsWith(">") ||
        /^[-*]\s+/.test(next) ||
        /^\d+\.\s+/.test(next) ||
        (next.startsWith("|") &&
          index + 1 < lines.length &&
          isTableSeparator(lines[index + 1] ?? ""))
      ) {
        break;
      }
      paraLines.push(next);
      index += 1;
    }
    blocks.push({ kind: "text", text: paraLines.join(" ") });
  }

  return blocks;
}

export function noteSnippet(content: string): string {
  for (const paragraph of content.split(/\n\n+/)) {
    const line = paragraph.trim().split("\n")[0]?.trim() ?? "";
    if (
      line === "" ||
      line.startsWith("#") ||
      line.startsWith("```") ||
      line.startsWith("|") ||
      line.startsWith(">")
    ) {
      continue;
    }
    return line.replace(/[*`]/g, "").slice(0, 160);
  }
  return "";
}

export function MarkdownContent({
  content,
  activeDialect,
  className,
}: {
  content: string;
  activeDialect: EngineDialect;
  className?: string;
}): React.ReactElement {
  const [copiedIndex, setCopiedIndex] = useState<number | null>(null);
  const blocks = splitNoteBlocks(content);

  return (
    <div className={cn("flex flex-col gap-3", className)}>
      {blocks.map((block, idx) => (
        <NoteBlock
          key={idx}
          block={block}
          activeDialect={activeDialect}
          copied={copiedIndex === idx}
          onCopy={() => {
            if (block.kind !== "code") return;
            void navigator.clipboard.writeText(block.text).catch(() => {});
            setCopiedIndex(idx);
            setTimeout(
              () => setCopiedIndex((curr) => (curr === idx ? null : curr)),
              1400,
            );
          }}
        />
      ))}
    </div>
  );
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
            block.level === 1 && "border-b border-border pb-1.5 text-[16px]",
            block.level === 2 && "pt-1.5 text-[14px]",
            block.level === 3 &&
              "text-[11.5px] uppercase tracking-wider text-muted",
          )}
        >
          <InlineText text={block.text} />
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
        <div className="overflow-x-auto border border-border bg-surface">
          <table className="w-full border-collapse font-mono text-[11.5px]">
            <thead>
              <tr className="border-b border-border bg-surface-alt">
                {block.header.map((cell, index) => (
                  <th
                    key={index}
                    className="border-r border-border px-3 py-1.5 text-left text-[11px] font-semibold text-foreground last:border-r-0"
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
                  className="border-b border-border last:border-b-0 odd:bg-surface even:bg-surface-alt/35"
                >
                  {block.header.map((_, cellIndex) => (
                    <td
                      key={cellIndex}
                      className="border-r border-border px-3 py-1.5 align-top text-foreground/90 last:border-r-0"
                    >
                      <InlineText text={row[cellIndex] ?? ""} />
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      );
    case "quote":
      return (
        <blockquote className="border-l-2 border-primary bg-surface-alt/60 px-3 py-2 text-[12px] leading-relaxed text-muted">
          {block.lines.map((line, i) => (
            <p key={i}>
              <InlineText text={line} />
            </p>
          ))}
        </blockquote>
      );
    case "list":
      return block.ordered ? (
        <ol className="flex flex-col gap-1.5 pl-1 text-[12.5px] leading-relaxed text-foreground/85">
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
        <ul className="flex flex-col gap-1.5 pl-1 text-[12.5px] leading-relaxed text-foreground/85">
          {block.items.map((item, index) => (
            <li key={index} className="flex gap-2.5">
              <span
                className="mt-[8px] size-1 shrink-0 bg-primary"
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
        <p className="text-[12.5px] leading-[1.7] text-foreground/85">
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
      <div className="flex h-7 items-center justify-between border-b border-border bg-surface-alt px-2.5">
        <span className="flex items-center gap-1.5 font-mono text-[9.5px] uppercase tracking-wider text-muted">
          <span className="size-1.5 bg-primary" aria-hidden="true" />
          {badge}
        </span>
        <Tooltip>
          <TooltipTrigger asChild>
            <button
              type="button"
              aria-label={copied ? "Copied" : "Copy code"}
              onClick={onCopy}
              className="flex items-center gap-1 px-1.5 text-[10px] text-muted transition-colors hover:text-foreground"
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
    if (index > last) {
      tokens.push({ text: code.slice(last, index), className: "" });
    }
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
  if (last < code.length) {
    tokens.push({ text: code.slice(last), className: "" });
  }
  return tokens;
}

function InlineText({ text }: { text: string }): React.ReactElement {
  const parts = text
    .split(/(\*\*[^*]+\*\*|\*[^*]+\*|`[^`]+`)/g)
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
        if (part.startsWith("*") && part.endsWith("*") && part.length > 2) {
          return (
            <em key={index} className="italic text-foreground/90">
              {part.slice(1, -1)}
            </em>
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
