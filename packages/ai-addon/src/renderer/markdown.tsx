import * as React from "react";

interface CodeBlockSegment {
  kind: "code";
  lang: string;
  content: string;
}

interface TextBlockSegment {
  kind: "text";
  content: string;
}

type Segment = CodeBlockSegment | TextBlockSegment;

function splitCodeBlocks(raw: string): Segment[] {
  const segments: Segment[] = [];
  const regex = /(?:```|~~~)([a-zA-Z0-9_-]*)\r?\n([\s\S]*?)(?:```|~~~)/g;
  let lastIndex = 0;
  let match: RegExpExecArray | null;

  while ((match = regex.exec(raw)) !== null) {
    if (match.index > lastIndex) {
      const text = raw.slice(lastIndex, match.index).trim();
      if (text.length > 0) segments.push({ kind: "text", content: text });
    }
    segments.push({
      kind: "code",
      lang: (match[1] ?? "").toLowerCase(),
      content: (match[2] ?? "").replace(/\s+$/, ""),
    });
    lastIndex = regex.lastIndex;
  }

  if (lastIndex < raw.length) {
    const rest = raw.slice(lastIndex).trim();
    if (rest.length > 0) segments.push({ kind: "text", content: rest });
  }

  return segments.length > 0 ? segments : [{ kind: "text", content: raw }];
}

function safeHref(raw: string): string | null {
  try {
    const parsed = new URL(raw.trim());
    if (parsed.protocol === "https:" || parsed.protocol === "http:") {
      return parsed.toString();
    }
  } catch {}
  return null;
}

function renderInline(text: string, keyPrefix: string): React.ReactNode[] {
  const nodes: React.ReactNode[] = [];
  const tokenRe =
    /(`[^`\n]+`|\*\*[^*\n]+\*\*|~~[^~\n]+~~|\*[^*\n]+\*|\[[^\]\n]+\]\([^)\s\n]+\))/g;
  let last = 0;
  let match: RegExpExecArray | null;
  let idx = 0;

  while ((match = tokenRe.exec(text)) !== null) {
    if (match.index > last) {
      nodes.push(text.slice(last, match.index));
    }
    const token = match[0];
    const key = `${keyPrefix}-${idx++}`;
    if (token.startsWith("`") && token.endsWith("`")) {
      nodes.push(<code key={key}>{token.slice(1, -1)}</code>);
    } else if (token.startsWith("**") && token.endsWith("**")) {
      nodes.push(
        <strong key={key} className="font-semibold text-foreground">
          {renderInline(token.slice(2, -2), `${key}-b`)}
        </strong>,
      );
    } else if (token.startsWith("~~") && token.endsWith("~~")) {
      nodes.push(<del key={key}>{token.slice(2, -2)}</del>);
    } else if (token.startsWith("*") && token.endsWith("*")) {
      nodes.push(<em key={key}>{renderInline(token.slice(1, -1), `${key}-i`)}</em>);
    } else if (token.startsWith("[")) {
      const linkMatch = /^\[([^\]\n]+)\]\(([^)\s\n]+)\)$/.exec(token);
      const href = linkMatch ? safeHref(linkMatch[2] ?? "") : null;
      if (linkMatch && href) {
        nodes.push(
          <a key={key} href={href} target="_blank" rel="noreferrer noopener">
            {linkMatch[1]}
          </a>,
        );
      } else {
        nodes.push(token);
      }
    }
    last = tokenRe.lastIndex;
  }

  if (last < text.length) {
    nodes.push(text.slice(last));
  }
  return nodes;
}

function splitTableRow(line: string): string[] {
  const trimmed = line.trim().replace(/^\|/, "").replace(/\|$/, "");
  return trimmed.split("|").map((cell) => cell.trim());
}

function isTableSeparator(line: string): boolean {
  const trimmed = line.trim();
  if (!trimmed.includes("-")) return false;
  return /^\|?(\s*:?-{2,}:?\s*\|)+\s*:?-{2,}:?\s*\|?$/.test(trimmed) ||
    /^\|(\s*:?-{2,}:?\s*\|)+$/.test(trimmed);
}

function renderMarkdownBlock(
  text: string,
  blockPrefix: string,
): React.ReactElement {
  const lines = text.split(/\r?\n/);
  const elements: React.ReactElement[] = [];
  let i = 0;

  while (i < lines.length) {
    const line = lines[i] ?? "";
    const trimmed = line.trim();

    if (trimmed.length === 0) {
      i += 1;
      continue;
    }

    if (/^(?:-{3,}|\*{3,}|_{3,})$/.test(trimmed)) {
      elements.push(<hr key={`${blockPrefix}-hr-${i}`} />);
      i += 1;
      continue;
    }

    const headingMatch = /^(#{1,4})\s+(.+)$/.exec(trimmed);
    if (headingMatch) {
      const level = headingMatch[1]!.length;
      const body = renderInline(headingMatch[2]!, `${blockPrefix}-h-${i}`);
      const Tag = (`h${level}` as "h1" | "h2" | "h3" | "h4");
      elements.push(<Tag key={`${blockPrefix}-h-${i}`}>{body}</Tag>);
      i += 1;
      continue;
    }

    if (trimmed.startsWith(">")) {
      const quoteLines: string[] = [];
      while (i < lines.length && (lines[i] ?? "").trim().startsWith(">")) {
        quoteLines.push((lines[i] ?? "").trim().replace(/^>\s?/, ""));
        i += 1;
      }
      elements.push(
        <blockquote key={`${blockPrefix}-q-${i}`}>
          {renderInline(quoteLines.join(" "), `${blockPrefix}-qt-${i}`)}
        </blockquote>,
      );
      continue;
    }

    if (
      line.includes("|") &&
      i + 1 < lines.length &&
      isTableSeparator(lines[i + 1] ?? "")
    ) {
      const headers = splitTableRow(line);
      i += 2;
      const bodyRows: string[][] = [];
      while (i < lines.length && (lines[i] ?? "").includes("|")) {
        bodyRows.push(splitTableRow(lines[i] ?? ""));
        i += 1;
      }
      elements.push(
        <div key={`${blockPrefix}-tbl-${i}`} className="lzx-ai-md-table-wrap">
          <table className="lzx-ai-md-table">
            <thead>
              <tr>
                {headers.map((head, hIdx) => (
                  <th key={hIdx}>{renderInline(head, `${blockPrefix}-th-${i}-${hIdx}`)}</th>
                ))}
              </tr>
            </thead>
            <tbody>
              {bodyRows.map((row, rIdx) => (
                <tr key={rIdx}>
                  {headers.map((_, cIdx) => (
                    <td key={cIdx}>
                      {renderInline(row[cIdx] ?? "", `${blockPrefix}-td-${i}-${rIdx}-${cIdx}`)}
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>,
      );
      continue;
    }

    if (/^[-*]\s+/.test(trimmed)) {
      const items: string[] = [];
      while (i < lines.length && /^\s*[-*]\s+/.test(lines[i] ?? "")) {
        items.push((lines[i] ?? "").replace(/^\s*[-*]\s+/, "").trim());
        i += 1;
      }
      elements.push(
        <ul key={`${blockPrefix}-ul-${i}`}>
          {items.map((entry, idx) => (
            <li key={idx}>{renderInline(entry, `${blockPrefix}-li-${i}-${idx}`)}</li>
          ))}
        </ul>,
      );
      continue;
    }

    if (/^\d+\.\s+/.test(trimmed)) {
      const items: string[] = [];
      while (i < lines.length && /^\s*\d+\.\s+/.test(lines[i] ?? "")) {
        items.push((lines[i] ?? "").replace(/^\s*\d+\.\s+/, "").trim());
        i += 1;
      }
      elements.push(
        <ol key={`${blockPrefix}-ol-${i}`}>
          {items.map((entry, idx) => (
            <li key={idx}>{renderInline(entry, `${blockPrefix}-oli-${i}-${idx}`)}</li>
          ))}
        </ol>,
      );
      continue;
    }

    const paraLines: string[] = [trimmed];
    i += 1;
    while (i < lines.length) {
      const peek = (lines[i] ?? "").trim();
      if (
        peek.length === 0 ||
        /^(#{1,4}\s+|[-*]\s+|\d+\.\s+|>|(?:-{3,}|\*{3,}|_{3,})$)/.test(peek) ||
        (peek.includes("|") && i + 1 < lines.length && isTableSeparator(lines[i + 1] ?? ""))
      ) {
        break;
      }
      paraLines.push(peek);
      i += 1;
    }
    elements.push(
      <p key={`${blockPrefix}-p-${i}`}>
        {renderInline(paraLines.join(" "), `${blockPrefix}-pt-${i}`)}
      </p>,
    );
  }

  return <div className="lzx-ai-md">{elements}</div>;
}

export function MarkdownMessage({
  text,
  messageId,
  dialect,
  copiedKey,
  onCopyCode,
  onInsertSql,
}: {
  text: string;
  messageId: string;
  dialect: string;
  copiedKey: string | null;
  onCopyCode: (key: string, content: string) => void;
  onInsertSql?: (sql: string) => void;
}): React.ReactElement {
  const segments = splitCodeBlocks(text);

  return (
    <div className="flex flex-col gap-1.5">
      {segments.map((seg, idx) =>
        seg.kind === "code" ? (
          <div key={idx} className="my-1">
            {seg.lang ? (
              <div className="border-x border-t border-border bg-surface-alt px-2 py-0.5 font-mono text-[9.5px] uppercase text-muted-dim">
                {seg.lang}
              </div>
            ) : null}
            <pre className="lzx-ai-pre !m-0">{seg.content}</pre>
            <div className="flex items-center gap-1.5 pt-1">
              <button
                type="button"
                onClick={() => onCopyCode(`${messageId}-${idx}`, seg.content)}
                className="border border-border bg-surface-alt px-2 py-0.5 font-mono text-[10px] text-muted hover:text-foreground"
              >
                {copiedKey === `${messageId}-${idx}` ? "Copied" : "Copy"}
              </button>
              {onInsertSql !== undefined &&
              (seg.lang === "" ||
                seg.lang === "sql" ||
                seg.lang === dialect ||
                seg.lang === "tsql" ||
                seg.lang === "postgres" ||
                seg.lang === "postgresql" ||
                seg.lang === "mysql" ||
                seg.lang === "sqlite") ? (
                <button
                  type="button"
                  onClick={() => onInsertSql(seg.content)}
                  className="border border-primary/50 bg-primary/10 px-2 py-0.5 font-mono text-[10px] text-primary hover:bg-primary/20"
                >
                  Insert into editor
                </button>
              ) : null}
            </div>
          </div>
        ) : (
          <React.Fragment key={idx}>
            {renderMarkdownBlock(seg.content, `${messageId}-${idx}`)}
          </React.Fragment>
        ),
      )}
    </div>
  );
}
