import * as React from "react";
import { useEffect, useMemo, useRef, useState } from "react";
import {
  runAgentTurn,
  type AssistantPageContext,
} from "../agent/tools";
import type {
  AgentMessage,
  AiConfigView,
  ChatTurnRequest,
  ChatTurnResponse,
} from "../shared/types";
import { getAddonHost, invokeAi } from "./host";

interface ThreadItem {
  id: string;
  role: "user" | "assistant" | "error";
  text: string;
  tools: string[];
}

interface QuickChip {
  label: string;
  prompt: string;
}

function chipsForPage(context: AssistantPageContext): QuickChip[] {
  switch (context.page) {
    case "editor": {
      const chips: QuickChip[] = [
        { label: "Explain query", prompt: "Explain what the current SQL query does." },
      ];
      if (context.editor?.lastError) {
        chips.push({
          label: "Fix error",
          prompt: "Inspect the current SQL and execution error, and provide a corrected query.",
        });
      }
      chips.push(
        { label: "Optimize", prompt: "Suggest index or query optimizations for the current SQL." },
        { label: "Write query", prompt: "List the available tables and help me draft a clean SQL query." },
      );
      return chips;
    }
    case "schema":
      return [
        { label: "Explain schema", prompt: "Summarize the tables and core entities in this database." },
        { label: "Show relationships", prompt: "Inspect table keys and explain how tables join together." },
        { label: "Suggest sample queries", prompt: "Suggest 3 useful analytical queries for this schema." },
      ];
    case "practice": {
      const chips: QuickChip[] = [
        { label: "Next hint", prompt: "Give me a concise next hint without giving away the complete answer." },
      ];
      if (context.practice?.errorMessage) {
        chips.push({
          label: "Explain error",
          prompt: "Explain why my current attempt failed and how to fix it.",
        });
      }
      chips.push(
        { label: "Explain my query", prompt: "Review my current query attempt and point out any bugs." },
        { label: "Approach", prompt: "Outline the step-by-step SQL strategy for solving this question." },
      );
      return chips;
    }
    case "notes":
      return [
        { label: "Explain topic", prompt: "Explain the concept covered in this study note clearly." },
        { label: "SQL example", prompt: "Give a practical SQL example demonstrating this note in the active dialect." },
        { label: "Summarize", prompt: "Summarize the key takeaways from this note in bullet points." },
        { label: "Quiz me", prompt: "Ask me one short practice check question based on this note." },
      ];
  }
}

interface MessageSegment {
  kind: "text" | "code";
  content: string;
  lang: string;
}

function parseMessageSegments(raw: string): MessageSegment[] {
  const segments: MessageSegment[] = [];
  const regex = /```([a-zA-Z0-9_-]*)\n([\s\S]*?)```/g;
  let lastIndex = 0;
  let match: RegExpExecArray | null;

  while ((match = regex.exec(raw)) !== null) {
    if (match.index > lastIndex) {
      const text = raw.slice(lastIndex, match.index).trim();
      if (text.length > 0) {
        segments.push({ kind: "text", content: text, lang: "" });
      }
    }
    segments.push({
      kind: "code",
      content: (match[2] ?? "").trim(),
      lang: (match[1] ?? "sql").toLowerCase() || "sql",
    });
    lastIndex = match.index + match[0].length;
  }

  if (lastIndex < raw.length) {
    const tail = raw.slice(lastIndex).trim();
    if (tail.length > 0) {
      segments.push({ kind: "text", content: tail, lang: "" });
    }
  }
  return segments;
}

export function AiDrawer({
  context,
}: {
  context: AssistantPageContext;
}): React.ReactElement {
  const { Badge, Button, Textarea } = getAddonHost().ui;

  const [config, setConfig] = useState<AiConfigView | null>(null);
  const [input, setInput] = useState("");
  const [thread, setThread] = useState<ThreadItem[]>([]);
  const [agentHistory, setAgentHistory] = useState<AgentMessage[]>([]);
  const [liveTools, setLiveTools] = useState<string[]>([]);
  const [running, setRunning] = useState(false);
  const [copiedKey, setCopiedKey] = useState<string | null>(null);

  const cancelledRef = useRef(false);
  const threadEndRef = useRef<HTMLDivElement | null>(null);

  const onClose = context.onClose;
  useEffect(() => {
    void invokeAi<AiConfigView>("config.get")
      .then(setConfig)
      .catch(() => undefined);
  }, []);

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent): void => {
      if (event.key === "Escape" && context.open) {
        onClose();
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [context.open, onClose]);

  useEffect(() => {
    threadEndRef.current?.scrollIntoView({ behavior: "smooth" });
  }, [thread.length, liveTools.length]);

  const chips = useMemo(() => chipsForPage(context), [context]);

  const insertHandler =
    context.page === "editor"
      ? context.editor?.onInsertSql
      : context.page === "practice"
        ? context.practice?.onInsertSql
        : undefined;

  const sendPrompt = async (promptText: string): Promise<void> => {
    const trimmed = promptText.trim();
    if (trimmed.length === 0 || running) return;

    const currentConfig =
      config ?? (await invokeAi<AiConfigView>("config.get").catch(() => null));
    if (currentConfig === null) return;
    setConfig(currentConfig);

    cancelledRef.current = false;
    setRunning(true);
    setLiveTools([]);
    setInput("");

    const userId = `u-${Date.now()}`;
    setThread((prev) => [
      ...prev,
      { id: userId, role: "user", text: trimmed, tools: [] },
    ]);

    const usedTools: string[] = [];
    try {
      const reply = await runAgentTurn({
        userText: trimmed,
        history: agentHistory,
        context,
        privacy: currentConfig.privacySettings,
        callMainTurn: (req: ChatTurnRequest) =>
          invokeAi<ChatTurnResponse>("chat.turn", req),
        onToolBadge: (label) => {
          usedTools.push(label);
          setLiveTools([...usedTools]);
        },
        isCancelled: () => cancelledRef.current,
      });

      setThread((prev) => [
        ...prev,
        { id: `a-${Date.now()}`, role: "assistant", text: reply, tools: usedTools },
      ]);
      setAgentHistory((prev) => [
        ...prev.slice(-6),
        { role: "user", content: trimmed },
        { role: "assistant", content: reply },
      ]);
    } catch (error) {
      const msg = error instanceof Error ? error.message : String(error);
      if (msg !== "Cancelled") {
        setThread((prev) => [
          ...prev,
          { id: `e-${Date.now()}`, role: "error", text: msg, tools: usedTools },
        ]);
      }
    } finally {
      setLiveTools([]);
      setRunning(false);
    }
  };

  const contextTag = `${context.page.charAt(0).toUpperCase()}${context.page.slice(1)} · ${context.dialect.toUpperCase()}`;

  const isLocalCustom =
    config?.baseUrl !== null &&
    config?.baseUrl !== undefined &&
    /^http:\/\/(localhost|127\.0\.0\.1|\[::1\])/i.test(config.baseUrl);
  const readyToChat = config === null || config.hasKey || isLocalCustom;

  return (
    <div className="flex h-full min-h-0 flex-col bg-surface text-foreground">
      <div className="flex h-10 shrink-0 items-center justify-between gap-2 border-b border-border bg-surface-alt px-3">
        <div className="flex min-w-0 items-center gap-2">
          <span className="font-mono text-[10.5px] font-semibold uppercase tracking-wider text-primary">
            Assistant
          </span>
          <Badge variant="outline" className="truncate font-mono text-[9.5px]">
            {contextTag}
          </Badge>
        </div>
        <div className="flex shrink-0 items-center gap-1">
          {thread.length > 0 ? (
            <Button
              variant="ghost"
              size="xs"
              disabled={running}
              onClick={() => {
                setThread([]);
                setAgentHistory([]);
              }}
            >
              Clear
            </Button>
          ) : null}
          <Button
            variant="ghost"
            size="xs"
            aria-label="Close assistant drawer"
            onClick={() => context.onClose()}
          >
            ✕
          </Button>
        </div>
      </div>

      {!readyToChat ? (
        <div className="flex flex-1 flex-col items-center justify-center gap-3 p-4 text-center">
          <p className="text-[12.5px] font-medium text-foreground">
            API Key Not Configured
          </p>
          <p className="text-[11.5px] leading-relaxed text-muted">
            Configure your API key and Base URL in Assistant Settings before
            starting a conversation.
          </p>
          <Button
            size="sm"
            onClick={() => {
              window.location.assign("/settings?tab=assistant");
            }}
          >
            Open Assistant Settings
          </Button>
        </div>
      ) : (
        <>
          <div className="flex shrink-0 flex-wrap gap-1.5 border-b border-border bg-surface px-3 py-2">
            {chips.map((chip) => (
              <button
                key={chip.label}
                type="button"
                disabled={running}
                onClick={() => void sendPrompt(chip.prompt)}
                className="border border-border bg-surface-alt px-2 py-1 text-[10.5px] text-muted transition-colors hover:border-primary/50 hover:text-foreground disabled:opacity-50"
              >
                {chip.label}
              </button>
            ))}
          </div>

          <div className="min-h-0 flex-1 overflow-y-auto px-3 py-3">
            {thread.length === 0 && !running ? (
              <p className="py-6 text-center text-[11.5px] text-muted-dim">
                Pick a quick action or ask a SQL question grounded in{" "}
                <span className="font-mono text-foreground">
                  {context.databaseName ?? "active context"}
                </span>
                .
              </p>
            ) : (
              <div className="flex flex-col gap-3">
                {thread.map((item) => (
                  <div
                    key={item.id}
                    className={
                      item.role === "user"
                        ? "ml-6 border border-border bg-surface-alt px-2.5 py-2 text-[12px]"
                        : item.role === "error"
                          ? "border border-destructive/40 bg-destructive/10 px-2.5 py-2 text-[11.5px] text-destructive"
                          : "border border-border bg-background px-2.5 py-2 text-[12px]"
                    }
                  >
                    {item.tools.length > 0 ? (
                      <div className="mb-1.5 flex flex-wrap gap-1">
                        {item.tools.map((tool, idx) => (
                          <span
                            key={`${tool}-${idx}`}
                            className="border border-border bg-surface-alt px-1.5 py-0.5 font-mono text-[9.5px] text-muted-dim"
                          >
                            {tool}
                          </span>
                        ))}
                      </div>
                    ) : null}

                    {parseMessageSegments(item.text).map((seg, idx) =>
                      seg.kind === "code" ? (
                        <div key={idx} className="my-1.5">
                          <pre className="lzx-ai-pre">{seg.content}</pre>
                          <div className="flex items-center gap-1.5 pt-1">
                            <button
                              type="button"
                              onClick={() => {
                                void navigator.clipboard.writeText(seg.content);
                                setCopiedKey(`${item.id}-${idx}`);
                                window.setTimeout(() => setCopiedKey(null), 1200);
                              }}
                              className="border border-border bg-surface-alt px-2 py-0.5 font-mono text-[10px] text-muted hover:text-foreground"
                            >
                              {copiedKey === `${item.id}-${idx}`
                                ? "Copied"
                                : "Copy"}
                            </button>
                            {insertHandler !== undefined &&
                            (seg.lang === "sql" ||
                              seg.lang === context.dialect ||
                              seg.lang === "tsql" ||
                              seg.lang === "postgresql") ? (
                              <button
                                type="button"
                                onClick={() => insertHandler(seg.content)}
                                className="border border-primary/50 bg-primary/10 px-2 py-0.5 font-mono text-[10px] text-primary hover:bg-primary/20"
                              >
                                Insert into editor
                              </button>
                            ) : null}
                          </div>
                        </div>
                      ) : (
                        <p
                          key={idx}
                          className="whitespace-pre-wrap leading-relaxed"
                        >
                          {seg.content}
                        </p>
                      ),
                    )}
                  </div>
                ))}

                {running ? (
                  <div className="border border-border bg-surface-alt/50 px-2.5 py-2 text-[11px] text-muted">
                    <div className="font-mono text-[10.5px]">Thinking…</div>
                    {liveTools.length > 0 ? (
                      <div className="mt-1 flex flex-wrap gap-1">
                        {liveTools.map((tool, idx) => (
                          <span
                            key={`${tool}-${idx}`}
                            className="border border-border bg-surface px-1.5 py-0.5 font-mono text-[9.5px] text-primary"
                          >
                            {tool}
                          </span>
                        ))}
                      </div>
                    ) : null}
                  </div>
                ) : null}
                <div ref={threadEndRef} />
              </div>
            )}
          </div>

          <form
            onSubmit={(event) => {
              event.preventDefault();
              void sendPrompt(input);
            }}
            className="flex shrink-0 flex-col gap-2 border-t border-border bg-surface p-2.5"
          >
            <Textarea
              value={input}
              rows={2}
              placeholder="Ask about query, error, schema, or note…"
              disabled={running}
              className="min-h-0 resize-none text-[12px]"
              onChange={(e: React.ChangeEvent<HTMLTextAreaElement>) =>
                setInput(e.target.value)
              }
              onKeyDown={(e: React.KeyboardEvent<HTMLTextAreaElement>) => {
                if (e.key === "Enter" && !e.shiftKey) {
                  e.preventDefault();
                  void sendPrompt(input);
                }
              }}
            />
            <div className="flex items-center justify-between gap-2">
              <span className="truncate font-mono text-[10px] text-muted-dim">
                {config?.model || "Default model"}
              </span>
              {running ? (
                <Button
                  type="button"
                  variant="outline"
                  size="xs"
                  onClick={() => {
                    cancelledRef.current = true;
                  }}
                >
                  Stop
                </Button>
              ) : (
                <Button
                  type="submit"
                  size="xs"
                  disabled={input.trim().length === 0}
                >
                  Send
                </Button>
              )}
            </div>
          </form>
        </>
      )}
    </div>
  );
}
