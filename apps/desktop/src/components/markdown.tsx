"use client";

import {
  Children,
  createContext,
  isValidElement,
  memo,
  useContext,
  useMemo,
  useState,
  type ReactNode,
} from "react";
import { Check, Copy } from "lucide-react";
import ReactMarkdown, { type Components } from "react-markdown";
import remarkGfm from "remark-gfm";
import rehypeRaw from "rehype-raw";
import {
  MSSQL,
  MySQL,
  PostgreSQL,
  SQLite,
  StandardSQL,
  type SQLDialect,
} from "@codemirror/lang-sql";
import { highlightTree, tagHighlighter, tags } from "@lezer/highlight";

type RichTag = "mark" | "sup" | "sub";

interface MdastNode {
  type: string;
  value?: string;
  url?: string;
  data?: { hName?: string };
  children?: MdastNode[];
}

type InlineToken =
  | { kind: "node"; node: MdastNode }
  | { kind: "delim"; tag: RichTag; raw: string; canOpen: boolean; canClose: boolean };

function tokenizeRichDelims(
  text: string,
  hasPrevSibling: boolean,
  hasNextSibling: boolean,
): InlineToken[] {
  const tokens: InlineToken[] = [];
  let plainStart = 0;
  let i = 0;
  const len = text.length;

  const flushPlain = (end: number): void => {
    if (end > plainStart) {
      tokens.push({ kind: "node", node: { type: "text", value: text.slice(plainStart, end) } });
    }
  };

  while (i < len) {
    const ch = text[i]!;
    const prev = i > 0 ? text[i - 1]! : "";
    let tag: RichTag | null = null;
    let width = 1;

    if (ch === "=" && text[i + 1] === "=" && prev !== "=" && text[i + 2] !== "=") {
      tag = "mark";
      width = 2;
    } else if (ch === "^" && prev !== "^" && text[i + 1] !== "^") {
      tag = "sup";
    } else if (ch === "~" && prev !== "~" && text[i + 1] !== "~") {
      tag = "sub";
    }

    if (tag !== null) {
      const after = text[i + width];
      const before = i > 0 ? text[i - 1] : undefined;
      const canOpen = after !== undefined ? !/\s/.test(after) : hasNextSibling;
      const canClose = before !== undefined ? !/\s/.test(before) : hasPrevSibling;
      if (canOpen || canClose) {
        flushPlain(i);
        tokens.push({
          kind: "delim",
          tag,
          raw: text.slice(i, i + width),
          canOpen,
          canClose,
        });
        i += width;
        plainStart = i;
        continue;
      }
    }
    i += 1;
  }

  flushPlain(len);
  return tokens;
}

function pairInlineTokens(tokens: InlineToken[], start = 0, end = tokens.length): MdastNode[] {
  const out: MdastNode[] = [];
  let i = start;
  while (i < end) {
    const token = tokens[i]!;
    if (token.kind === "node") {
      out.push(token.node);
      i += 1;
      continue;
    }
    if (token.canOpen) {
      let match = -1;
      for (let j = i + 1; j < end; j += 1) {
        const candidate = tokens[j]!;
        if (candidate.kind === "delim" && candidate.tag === token.tag && candidate.canClose) {
          match = j;
          break;
        }
      }
      if (match !== -1 && match > i + 1) {
        out.push({
          type: "richInline",
          data: { hName: token.tag },
          children: pairInlineTokens(tokens, i + 1, match),
        });
        i = match + 1;
        continue;
      }
    }
    out.push({ type: "text", value: token.raw });
    i += 1;
  }
  return out;
}

function transformRichTree(node: MdastNode): void {
  if (!node.children || node.type === "code" || node.type === "inlineCode" || node.type === "definition") {
    return;
  }
  if (
    node.type === "link" &&
    node.children.length === 1 &&
    node.children[0]?.type === "text" &&
    node.children[0].value === node.url
  ) {
    return;
  }

  for (const child of node.children) {
    transformRichTree(child);
  }

  if (!node.children.some((child) => child.type === "text")) return;

  const tokens: InlineToken[] = [];
  const children = node.children;
  for (let i = 0; i < children.length; i += 1) {
    const child = children[i]!;
    if (child.type === "text" && typeof child.value === "string") {
      tokens.push(
        ...tokenizeRichDelims(child.value, i > 0, i < children.length - 1),
      );
    } else {
      tokens.push({ kind: "node", node: child });
    }
  }
  node.children = pairInlineTokens(tokens);
}

function remarkRichInline() {
  return (tree: MdastNode) => {
    transformRichTree(tree);
  };
}

type CodeLang = "sql" | "json" | "bash" | "javascript" | "typescript" | "python";

const LANGUAGE_ALIASES: Record<string, CodeLang> = {
  sql: "sql",
  sqlite: "sql",
  postgres: "sql",
  postgresql: "sql",
  mysql: "sql",
  mariadb: "sql",
  tsql: "sql",
  mssql: "sql",
  plpgsql: "sql",
  json: "json",
  json5: "json",
  jsonc: "json",
  bash: "bash",
  sh: "bash",
  shell: "bash",
  zsh: "bash",
  console: "bash",
  js: "javascript",
  jsx: "javascript",
  javascript: "javascript",
  node: "javascript",
  ts: "typescript",
  tsx: "typescript",
  typescript: "typescript",
  py: "python",
  python: "python",
};

const SQL_DIALECTS: Record<string, SQLDialect> = {
  sqlite: SQLite,
  postgres: PostgreSQL,
  postgresql: PostgreSQL,
  plpgsql: PostgreSQL,
  mysql: MySQL,
  mariadb: MySQL,
  tsql: MSSQL,
  mssql: MSSQL,
};

const SQL_HIGHLIGHTER = tagHighlighter([
  {
    tag: [
      tags.keyword,
      tags.definitionKeyword,
      tags.controlKeyword,
      tags.operatorKeyword,
      tags.modifier,
    ],
    class: "token keyword",
  },
  { tag: [tags.string, tags.special(tags.string)], class: "token string" },
  { tag: [tags.number, tags.integer, tags.float], class: "token number" },
  { tag: [tags.bool, tags.null], class: "token boolean" },
  {
    tag: [tags.comment, tags.lineComment, tags.blockComment],
    class: "token comment",
  },
  {
    tag: [
      tags.function(tags.variableName),
      tags.typeName,
      tags.standard(tags.typeName),
    ],
    class: "token function",
  },
  {
    tag: [
      tags.operator,
      tags.arithmeticOperator,
      tags.compareOperator,
      tags.logicOperator,
    ],
    class: "token operator",
  },
  {
    tag: [tags.punctuation, tags.paren, tags.brace, tags.squareBracket],
    class: "token punctuation",
  },
]);

const KEYWORDS: Record<Exclude<CodeLang, "sql">, Set<string>> = {
  json: new Set(["true", "false", "null"]),
  bash: new Set([
    "if", "then", "else", "elif", "fi", "for", "in", "do", "done", "case",
    "esac", "while", "until", "function", "return", "exit", "export", "local",
    "readonly", "set", "unset", "echo", "printf", "cd", "ls", "rm", "cp",
    "mv", "mkdir", "grep", "curl", "cat", "true", "false",
  ]),
  javascript: new Set([
    "const", "let", "var", "function", "return", "if", "else", "for", "while",
    "switch", "case", "break", "continue", "default", "import", "from", "export",
    "async", "await", "try", "catch", "finally", "throw", "new", "class",
    "extends", "typeof", "instanceof", "true", "false", "null", "undefined",
  ]),
  typescript: new Set([
    "const", "let", "var", "function", "return", "if", "else", "for", "while",
    "switch", "case", "break", "continue", "default", "import", "from", "export",
    "async", "await", "try", "catch", "finally", "throw", "new", "class",
    "extends", "type", "interface", "enum", "implements", "readonly", "as",
    "keyof", "typeof", "true", "false", "null", "undefined",
  ]),
  python: new Set([
    "def", "class", "return", "if", "elif", "else", "for", "in", "while",
    "break", "continue", "pass", "import", "from", "as", "try", "except",
    "finally", "raise", "with", "yield", "lambda", "and", "or", "not", "is",
    "None", "True", "False", "async", "await",
  ]),
};

const GENERIC_TOKEN_RE =
  /(\/\/[^\n]*|\/\*[\s\S]*?\*\/|#[^\n]*)|("(?:\\.|[^"\\])*"|'(?:\\.|[^'\\])*'|`(?:\\.|[^`\\])*`)|\b(\d+(?:\.\d+)?(?:[eE][+-]?\d+)?)\b|\b([A-Za-z_$][\w$-]*)\b(?=\s*\()|\b([A-Za-z_$][\w$-]*)\b|([=<>!+\-*/%&|^~?:]+)|([{}()[\].,;])/g;

function highlightSql(code: string, rawTag: string): ReactNode[] {
  const dialect = SQL_DIALECTS[rawTag] ?? StandardSQL;
  const tree = dialect.language.parser.parse(code);
  const out: ReactNode[] = [];
  let pos = 0;
  let key = 0;
  highlightTree(tree, SQL_HIGHLIGHTER, (from, to, cls) => {
    if (from > pos) out.push(code.slice(pos, from));
    out.push(
      <span key={key++} className={cls}>
        {code.slice(from, to)}
      </span>,
    );
    pos = to;
  });
  if (pos < code.length) out.push(code.slice(pos));
  return out;
}

function highlightGeneric(
  code: string,
  lang: Exclude<CodeLang, "sql">,
): ReactNode[] {
  const keywords = KEYWORDS[lang];
  const out: ReactNode[] = [];
  let pos = 0;
  let key = 0;
  GENERIC_TOKEN_RE.lastIndex = 0;
  for (const match of code.matchAll(GENERIC_TOKEN_RE)) {
    const start = match.index ?? 0;
    if (start > pos) out.push(code.slice(pos, start));
    const full = match[0];
    let cls: string | null = null;
    if (match[1] !== undefined) {
      cls = lang === "bash" || lang === "python" ? (full.startsWith("#") ? "token comment" : null) : full.startsWith("#") ? null : "token comment";
    } else if (match[2] !== undefined) {
      cls = "token string";
    } else if (match[3] !== undefined) {
      cls = "token number";
    } else if (match[4] !== undefined) {
      cls = "token function";
    } else if (match[5] !== undefined && keywords.has(match[5])) {
      cls =
        full === "true" || full === "false" || full === "null" || full === "True" || full === "False" || full === "None"
          ? "token boolean"
          : "token keyword";
    } else if (match[6] !== undefined) {
      cls = "token operator";
    } else if (match[7] !== undefined) {
      cls = "token punctuation";
    }
    out.push(
      cls !== null ? (
        <span key={key++} className={cls}>
          {full}
        </span>
      ) : (
        full
      ),
    );
    pos = start + full.length;
  }
  if (pos < code.length) out.push(code.slice(pos));
  return out;
}

const COLLAPSED_LINES = 18;

function rawLangToken(raw: string): string {
  return raw.trim().toLowerCase().split(/[\s:]/)[0] ?? "";
}

function normalizeLanguage(raw: string): CodeLang | null {
  return LANGUAGE_ALIASES[rawLangToken(raw)] ?? null;
}

export interface MarkdownSqlActions {
  canNewTab?: boolean;
  onApply?: (sql: string, mode?: "replace" | "insert" | "new-tab") => void;
  onRun?: (sql: string) => void;
}

const MarkdownSqlActionsContext = createContext<MarkdownSqlActions | null>(null);

export function MarkdownSqlActionsProvider({
  value,
  children,
}: {
  value: MarkdownSqlActions | null;
  children: ReactNode;
}): React.ReactElement {
  return (
    <MarkdownSqlActionsContext.Provider value={value}>
      {children}
    </MarkdownSqlActionsContext.Provider>
  );
}

function CopyIcon({ copied }: { copied: boolean }) {
  return copied ? (
    <Check className="md-icon" aria-hidden="true" />
  ) : (
    <Copy className="md-icon" aria-hidden="true" />
  );
}

function CodeBlock({
  code,
  language,
}: {
  code: string;
  language: string;
}) {
  const [copied, setCopied] = useState(false);
  const [expanded, setExpanded] = useState(false);
  const sqlActions = useContext(MarkdownSqlActionsContext);
  const rawTag = rawLangToken(language);
  const grammar = normalizeLanguage(language);
  const lineCount = code.split("\n").length;
  const collapsible = lineCount > COLLAPSED_LINES;
  const label = grammar ?? (language.trim() || "Code");
  const highlighted = useMemo(() => {
    if (grammar === null) return null;
    return grammar === "sql"
      ? highlightSql(code, rawTag)
      : highlightGeneric(code, grammar);
  }, [code, grammar, rawTag]);

  const copy = async (): Promise<void> => {
    try {
      await navigator.clipboard.writeText(code);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1600);
    } catch {
      setCopied(false);
    }
  };

  return (
    <div className="md-code">
      <div className="md-code-bar">
        <span className="md-code-lang">{label}</span>
        <div className="md-code-actions">
          {grammar === "sql" && sqlActions?.onApply ? (
            <button
              type="button"
              className="md-code-btn"
              onClick={() => sqlActions.onApply?.(code, "replace")}
            >
              Apply
            </button>
          ) : null}
          {grammar === "sql" && sqlActions?.onApply && sqlActions.canNewTab ? (
            <button
              type="button"
              className="md-code-btn"
              onClick={() => sqlActions.onApply?.(code, "new-tab")}
            >
              New tab
            </button>
          ) : null}
          {grammar === "sql" && sqlActions?.onRun ? (
            <button
              type="button"
              className="md-code-btn"
              onClick={() => sqlActions.onRun?.(code)}
            >
              Run
            </button>
          ) : null}
          {collapsible ? (
            <button
              type="button"
              className="md-code-btn"
              aria-label={expanded ? "Collapse code" : "Expand code"}
              aria-expanded={expanded}
              onClick={() => setExpanded((value) => !value)}
            >
              {expanded ? "Collapse" : `Show ${lineCount} lines`}
            </button>
          ) : null}
          <button
            type="button"
            className="md-code-btn"
            aria-label="Copy code"
            onClick={() => void copy()}
          >
            <CopyIcon copied={copied} />
            {copied ? "Copied" : "Copy"}
          </button>
        </div>
      </div>
      <div className={`md-code-body${collapsible && !expanded ? " md-code-clipped" : ""}`}>
        {highlighted !== null ? (
          <pre className="md-syntax md-syntax-plain">
            <code>{highlighted}</code>
          </pre>
        ) : (
          <pre className="md-syntax md-syntax-plain">
            <code>{code}</code>
          </pre>
        )}
      </div>
    </div>
  );
}

const components: Components = {
  pre: ({ children }) => {
    const codeElement = Children.toArray(children).find((node) =>
      isValidElement<{ className?: string; children?: ReactNode }>(node),
    );
    if (
      codeElement &&
      isValidElement<{ className?: string; children?: ReactNode }>(codeElement)
    ) {
      const match = /language-([\w+#.-]+)/.exec(codeElement.props.className ?? "");
      const code = String(codeElement.props.children ?? "").replace(/\n$/, "");
      return <CodeBlock code={code} language={match?.[1] ?? ""} />;
    }
    return <pre className="md-syntax md-syntax-plain">{children}</pre>;
  },
  code: ({ className, children }) => (
    <code className={className ? `md-inline-code ${className}` : "md-inline-code"}>
      {children}
    </code>
  ),
  table: ({ children }) => (
    <div className="md-table-wrap">
      <table className="md-table">{children}</table>
    </div>
  ),
  a: ({ href, children, title }) => {
    const external = Boolean(href && !href.startsWith("#"));
    return (
      <a
        href={href}
        title={title}
        className="md-link"
        {...(external ? { target: "_blank", rel: "noopener noreferrer" } : {})}
      >
        {children}
      </a>
    );
  },
  img: ({ src, alt, title }) => (
    <img
      src={typeof src === "string" ? src : undefined}
      alt={alt ?? ""}
      title={title}
      loading="lazy"
      className="md-image"
    />
  ),
  input: ({ type, checked }) =>
    type === "checkbox" ? (
      <input type="checkbox" checked={Boolean(checked)} readOnly className="md-task-box" />
    ) : null,
};

interface MarkdownProps {
  text: string;
  className?: string;
}

function MarkdownRenderer({ text, className }: MarkdownProps): ReactNode {
  const source = typeof text === "string" ? text : "";
  if (source.trim().length === 0) return null;
  return (
    <div className={`md-root${className ? ` ${className}` : ""}`}>
      <ReactMarkdown
        remarkPlugins={[[remarkGfm, { singleTilde: false }], remarkRichInline]}
        rehypePlugins={[rehypeRaw]}
        components={components}
      >
        {source}
      </ReactMarkdown>
    </div>
  );
}

export const Markdown = memo(MarkdownRenderer);
