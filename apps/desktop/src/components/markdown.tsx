"use client";

import { Children, isValidElement, memo, useState, type ReactNode } from "react";
import ReactMarkdown, { type Components } from "react-markdown";
import remarkGfm from "remark-gfm";
import rehypeRaw from "rehype-raw";
import { PrismLight as SyntaxHighlighter } from "react-syntax-highlighter";
import bash from "react-syntax-highlighter/dist/esm/languages/prism/bash";
import javascript from "react-syntax-highlighter/dist/esm/languages/prism/javascript";
import json from "react-syntax-highlighter/dist/esm/languages/prism/json";
import python from "react-syntax-highlighter/dist/esm/languages/prism/python";
import sql from "react-syntax-highlighter/dist/esm/languages/prism/sql";
import typescript from "react-syntax-highlighter/dist/esm/languages/prism/typescript";

const GRAMMARS = {
  sql,
  json,
  bash,
  javascript,
  typescript,
  python,
} as const;

for (const [name, grammar] of Object.entries(GRAMMARS)) {
  SyntaxHighlighter.registerLanguage(name, grammar);
}

const LANGUAGE_ALIASES: Record<string, keyof typeof GRAMMARS> = {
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

const COLLAPSED_LINES = 18;

function normalizeLanguage(raw: string): keyof typeof GRAMMARS | null {
  const normalized = raw.trim().toLowerCase().split(/[\s:]/)[0] ?? "";
  return LANGUAGE_ALIASES[normalized] ?? null;
}

function CopyIcon({ copied }: { copied: boolean }) {
  return copied ? (
    <svg viewBox="0 0 16 16" aria-hidden="true" className="md-icon">
      <path
        d="M3 8.5l3 3 7-7"
        fill="none"
        stroke="currentColor"
        strokeWidth="1.6"
        strokeLinecap="square"
      />
    </svg>
  ) : (
    <svg viewBox="0 0 16 16" aria-hidden="true" className="md-icon">
      <rect
        x="5.75"
        y="5.75"
        width="7.5"
        height="7.5"
        fill="none"
        stroke="currentColor"
        strokeWidth="1.3"
      />
      <path
        d="M10.25 3.75v-1.5h-7.5v7.5h1.5"
        fill="none"
        stroke="currentColor"
        strokeWidth="1.3"
      />
    </svg>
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
  const grammar = normalizeLanguage(language);
  const lineCount = code.split("\n").length;
  const collapsible = lineCount > COLLAPSED_LINES;
  const label = grammar ?? (language.trim() || "Code");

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
        {grammar ? (
          <SyntaxHighlighter
            language={grammar}
            useInlineStyles={false}
            PreTag="div"
            CodeTag="code"
            className="md-syntax"
            wrapLongLines
          >
            {code}
          </SyntaxHighlighter>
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

export interface MarkdownProps {
  text: string;
  className?: string;
}

function MarkdownRenderer({ text, className }: MarkdownProps): ReactNode {
  const source = typeof text === "string" ? text : "";
  if (source.trim().length === 0) return null;
  return (
    <div className={`md-root${className ? ` ${className}` : ""}`}>
      <ReactMarkdown
        remarkPlugins={[remarkGfm]}
        rehypePlugins={[rehypeRaw]}
        components={components}
      >
        {source}
      </ReactMarkdown>
    </div>
  );
}

export const Markdown = memo(MarkdownRenderer);
