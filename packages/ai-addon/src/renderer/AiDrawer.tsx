import * as React from "react";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  runAgentSession,
  type AgentToolStep,
  type AssistantModelOption,
  type AssistantPageContext,
} from "../agent/tools";
import {
  isLocalEndpoint,
  type AgentMessage,
  type AiConfigView,
  type AiModelProfileView,
  type ChatStreamEvent,
  type ChatTurnRequest,
  type ChatTurnResponse,
} from "../shared/types";
import { getAddonHost, invokeAi, onAiEvent } from "./host";

interface ThreadItem {
  id: string;
  role: "user" | "assistant" | "error";
  text: string;
  thinking?: string;
  tools: AgentToolStep[];
  aborted?: boolean;
}

interface StoredThread {
  id: string;
  title: string;
  updatedAt: number;
  items: ThreadItem[];
  history: AgentMessage[];
}

interface ThreadStorePayload {
  activeId: string;
  threads: StoredThread[];
}

interface QuickPrompt {
  label: string;
  prompt: string;
}

const MODEL_CHANGED_EVENT = "logixzen:ai-model-changed";
const SETTINGS_PATH = "/settings?tab=assistant";
const CONTINUE_PROMPT =
  "Continue cleanly from the exact point where your previous response paused without repeating already written sections.";

function createId(prefix: string): string {
  return `${prefix}-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 7)}`;
}

function emptyThread(): StoredThread {
  return {
    id: createId("thread"),
    title: "New thread",
    updatedAt: Date.now(),
    items: [],
    history: [],
  };
}

function sanitizeStoredThreads(raw: unknown): ThreadStorePayload | null {
  if (raw === null || typeof raw !== "object" || Array.isArray(raw)) return null;
  const obj = raw as Record<string, unknown>;
  if (!Array.isArray(obj.threads)) return null;
  const threads: StoredThread[] = [];
  for (const entry of obj.threads) {
    if (entry === null || typeof entry !== "object") continue;
    const t = entry as Record<string, unknown>;
    if (typeof t.id !== "string" || !Array.isArray(t.items) || !Array.isArray(t.history)) {
      continue;
    }
    threads.push({
      id: t.id,
      title: typeof t.title === "string" && t.title.trim() ? t.title : "New thread",
      updatedAt: typeof t.updatedAt === "number" ? t.updatedAt : Date.now(),
      items: t.items as ThreadItem[],
      history: t.history as AgentMessage[],
    });
  }
  if (threads.length === 0) return null;
  const activeId =
    typeof obj.activeId === "string" && threads.some((t) => t.id === obj.activeId)
      ? obj.activeId
      : threads[0]!.id;
  return { activeId, threads };
}

function extractSqlBlocks(markdown: string): string[] {
  const blocks: string[] = [];
  const re = /```(?:sql|sqlite|postgres|postgresql|mysql|tsql)?\s*\r?\n([\s\S]*?)```/gi;
  let match: RegExpExecArray | null = re.exec(markdown);
  while (match !== null) {
    const code = match[1]?.trim();
    if (code) blocks.push(code);
    match = re.exec(markdown);
  }
  return blocks;
}

function quickPrompts(context: AssistantPageContext): QuickPrompt[] {
  switch (context.page) {
    case "editor": {
      const prompts: QuickPrompt[] = [
        { label: "Explain query", prompt: "Explain what the current SQL query does." },
        {
          label: "Optimize",
          prompt: "Inspect schema, explain plan, and suggest optimizations for the current SQL.",
        },
      ];
      if (context.editor?.lastError) {
        prompts.unshift({
          label: "Fix error",
          prompt: "Inspect the current SQL and its error, then give a corrected query.",
        });
      }
      prompts.push({
        label: "Draft query",
        prompt: "Inspect available tables and draft a clean SQL query for my database.",
      });
      return prompts;
    }
    case "schema":
      return [
        {
          label: "Explain schema",
          prompt: "Summarize all tables, relationships, and core entities in this database.",
        },
        {
          label: "Relationships",
          prompt: "Inspect primary and foreign keys and explain how these tables join.",
        },
        {
          label: "Sample queries",
          prompt: "Suggest useful analytical SQL queries for this schema.",
        },
      ];
    case "practice": {
      const prompts: QuickPrompt[] = [
        {
          label: "Next hint",
          prompt: "Give me a concise next hint without revealing the full answer.",
        },
        {
          label: "Review query",
          prompt: "Review my current query attempt and point out any bugs.",
        },
      ];
      if (context.practice?.errorMessage) {
        prompts.unshift({
          label: "Explain error",
          prompt: "Explain why my current attempt failed and how to fix it.",
        });
      }
      prompts.push({
        label: "Approach",
        prompt: "Outline the step-by-step SQL strategy for solving this question.",
      });
      return prompts;
    }
    case "notes":
      return [
        { label: "Explain topic", prompt: "Explain the concept in this study note clearly." },
        {
          label: "SQL example",
          prompt: "Give a practical SQL example for this note in the active dialect.",
        },
        { label: "Summarize", prompt: "Summarize the key takeaways from this note." },
        { label: "Quiz me", prompt: "Ask me one short check question based on this note." },
      ];
  }
}

function openAssistantSettings(context: AssistantPageContext): void {
  if (context.onOpenSettings) {
    context.onOpenSettings();
    return;
  }
  window.dispatchEvent(
    new CustomEvent("logixzen:navigate", { detail: SETTINGS_PATH }),
  );
}

export function AiDrawer({
  context,
}: {
  context: AssistantPageContext;
}): React.ReactElement {
  const { Button, Textarea, Markdown } = getAddonHost().ui;

  const [config, setConfig] = useState<AiConfigView | null>(null);
  const [threads, setThreads] = useState<StoredThread[]>(() => [emptyThread()]);
  const [activeThreadId, setActiveThreadId] = useState<string>("");
  const [threadsLoaded, setThreadsLoaded] = useState(false);
  const [threadsOpen, setThreadsOpen] = useState(false);

  const [input, setInput] = useState("");
  const [running, setRunning] = useState(false);
  const [liveThinking, setLiveThinking] = useState("");
  const [liveText, setLiveText] = useState("");
  const [liveTools, setLiveTools] = useState<AgentToolStep[]>([]);
  const [showLiveThinking, setShowLiveThinking] = useState(true);
  const [expandedThinkingIds, setExpandedThinkingIds] = useState<Set<string>>(
    () => new Set(),
  );
  const [expandedToolIds, setExpandedToolIds] = useState<Set<string>>(
    () => new Set(),
  );
  const [copiedKey, setCopiedKey] = useState<string | null>(null);

  const cancelledRef = useRef(false);
  const activeStreamIdRef = useRef<string | null>(null);
  const liveThinkingRef = useRef("");
  const liveTextRef = useRef("");
  const threadEndRef = useRef<HTMLDivElement | null>(null);

  const activeThread = useMemo(
    () => threads.find((t) => t.id === activeThreadId) ?? threads[0]!,
    [threads, activeThreadId],
  );

  const persistThreads = useCallback(
    (nextThreads: StoredThread[], nextActiveId: string) => {
      void invokeAi("threads.set", {
        activeId: nextActiveId,
        threads: nextThreads,
      }).catch(() => undefined);
    },
    [],
  );

  useEffect(() => {
    void invokeAi<unknown>("threads.get")
      .then((raw) => {
        const parsed = sanitizeStoredThreads(raw);
        if (parsed !== null) {
          setThreads(parsed.threads);
          setActiveThreadId(parsed.activeId);
        } else {
          const fresh = emptyThread();
          setThreads([fresh]);
          setActiveThreadId(fresh.id);
        }
      })
      .catch(() => {
        const fresh = emptyThread();
        setThreads([fresh]);
        setActiveThreadId(fresh.id);
      })
      .finally(() => setThreadsLoaded(true));
  }, []);

  const refreshConfig = useCallback((): void => {
    void invokeAi<AiConfigView>("config.get")
      .then((next) => setConfig(next))
      .catch(() => setConfig(null));
  }, []);

  useEffect(() => {
    refreshConfig();
    window.addEventListener(MODEL_CHANGED_EVENT, refreshConfig);
    return () => window.removeEventListener(MODEL_CHANGED_EVENT, refreshConfig);
  }, [refreshConfig, context.open]);

  useEffect(() => {
    return onAiEvent<ChatStreamEvent>("chat.stream", (event) => {
      if (!event || event.streamId !== activeStreamIdRef.current) return;
      if (event.type === "thinking_delta") {
        liveThinkingRef.current += event.delta;
        setLiveThinking(liveThinkingRef.current);
      } else if (event.type === "text_delta") {
        liveTextRef.current += event.delta;
        setLiveText(liveTextRef.current);
      }
    });
  }, []);

  useEffect(() => {
    threadEndRef.current?.scrollIntoView({ block: "end" });
  }, [activeThread.items.length, liveTools.length, liveText, liveThinking]);

  const modelOptions: AssistantModelOption[] = useMemo(() => {
    if (context.models && context.models.length > 0) return context.models;
    return (config?.modelViews ?? []).map((m) => ({
      id: m.id,
      name: m.name,
      providerName: m.providerName,
      isDefault: m.isDefault,
    }));
  }, [context.models, config]);

  const activeModel: AiModelProfileView | null = useMemo(() => {
    if (config === null || config.modelViews.length === 0) return null;
    const requested = context.selectedModelId?.trim();
    if (requested) {
      const selected = config.modelViews.find((item) => item.id === requested);
      if (selected) return selected;
    }
    return (
      config.modelViews.find((item) => item.isDefault) ??
      config.modelViews[0] ??
      null
    );
  }, [config, context.selectedModelId]);

  const missingKey =
    activeModel !== null && !activeModel.hasKey && !isLocalEndpoint(activeModel.baseUrl);
  const ready = activeModel !== null && !missingKey;

  const updateCurrentThread = useCallback(
    (updater: (current: StoredThread) => StoredThread) => {
      setThreads((prev) => {
        const targetId = activeThread.id;
        const next = prev.map((t) => (t.id === targetId ? updater(t) : t));
        persistThreads(next, targetId);
        return next;
      });
    },
    [activeThread.id, persistThreads],
  );

  const stopGeneration = useCallback(() => {
    cancelledRef.current = true;
    const streamId = activeStreamIdRef.current;
    if (streamId) {
      void invokeAi("chat.abort", { streamId }).catch(() => undefined);
    }
  }, []);

  const runTurn = async (
    promptText: string,
    options?: { resumeIndex?: number },
  ): Promise<void> => {
    const prompt = promptText.trim();
    if (prompt.length === 0 || running || !ready) return;

    const resumeIdx = options?.resumeIndex;
    const isResume = resumeIdx !== undefined;
    const baseItem = isResume ? activeThread.items[resumeIdx] : undefined;

    cancelledRef.current = false;
    const streamId = createId("stream");
    activeStreamIdRef.current = streamId;
    liveThinkingRef.current = "";
    liveTextRef.current = "";

    setRunning(true);
    setLiveThinking("");
    setLiveText("");
    setLiveTools([]);
    setShowLiveThinking(true);
    if (!isResume) {
      setInput("");
      const userItem: ThreadItem = {
        id: createId("u"),
        role: "user",
        text: prompt,
        tools: [],
      };
      updateCurrentThread((cur) => ({
        ...cur,
        title: cur.items.length === 0 ? prompt.slice(0, 48) : cur.title,
        updatedAt: Date.now(),
        items: [...cur.items, userItem],
      }));
    }

    const collectedTools: AgentToolStep[] = [];
    const baseTools = baseItem?.tools ?? [];

    try {
      const outcome = await runAgentSession({
        userText: prompt,
        history: activeThread.history,
        context,
        modelId: activeModel.id,
        streamId,
        callMainTurn: (request: ChatTurnRequest) =>
          invokeAi<ChatTurnResponse>("chat.turn", request),
        onToolStep: (step) => {
          const existingIdx = collectedTools.findIndex((s) => s.id === step.id);
          if (existingIdx >= 0) collectedTools[existingIdx] = step;
          else collectedTools.push(step);
          setLiveTools([...collectedTools]);
        },
        isCancelled: () => cancelledRef.current,
      });

      const mergedText = isResume
        ? [baseItem?.text, outcome.text || liveTextRef.current]
            .filter(Boolean)
            .join(baseItem?.text && (outcome.text || liveTextRef.current) ? "\n" : "")
        : outcome.text || liveTextRef.current;
      const mergedThinking = isResume
        ? [baseItem?.thinking, outcome.thinking || liveThinkingRef.current]
            .filter(Boolean)
            .join("\n\n")
        : outcome.thinking || liveThinkingRef.current;
      const mergedTools = isResume
        ? [...baseTools, ...outcome.toolSteps]
        : outcome.toolSteps;
      const wasAborted = outcome.status === "aborted";

      if (mergedText || mergedThinking || mergedTools.length > 0 || !wasAborted) {
        const assistantItem: ThreadItem = {
          id: baseItem?.id ?? createId("a"),
          role: "assistant",
          text: mergedText || (wasAborted ? "(Paused before output)" : "(Empty response)"),
          ...(mergedThinking ? { thinking: mergedThinking } : {}),
          tools: mergedTools,
          ...(wasAborted ? { aborted: true } : {}),
        };

        updateCurrentThread((cur) => ({
          ...cur,
          updatedAt: Date.now(),
          history: outcome.messages,
          items: isResume
            ? cur.items.map((it, idx) => (idx === resumeIdx ? assistantItem : it))
            : [...cur.items, assistantItem],
        }));
      }
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      if (message !== "Cancelled") {
        updateCurrentThread((cur) => ({
          ...cur,
          updatedAt: Date.now(),
          items: [
            ...cur.items,
            {
              id: createId("e"),
              role: "error",
              text: message,
              tools: collectedTools,
            },
          ],
        }));
      }
    } finally {
      activeStreamIdRef.current = null;
      liveThinkingRef.current = "";
      liveTextRef.current = "";
      setLiveThinking("");
      setLiveText("");
      setLiveTools([]);
      setRunning(false);
    }
  };

  const copyText = async (text: string, key: string): Promise<void> => {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedKey(key);
      window.setTimeout(() => setCopiedKey(null), 1500);
    } catch {
      setCopiedKey(null);
    }
  };

  const createNewThread = (): void => {
    if (running) return;
    const fresh = emptyThread();
    const next = [fresh, ...threads.filter((t) => t.items.length > 0)];
    setThreads(next);
    setActiveThreadId(fresh.id);
    setThreadsOpen(false);
    persistThreads(next, fresh.id);
  };

  const deleteThread = (id: string): void => {
    if (running) return;
    const remaining = threads.filter((t) => t.id !== id);
    const next = remaining.length > 0 ? remaining : [emptyThread()];
    const nextActive = next.some((t) => t.id === activeThread.id)
      ? activeThread.id
      : next[0]!.id;
    setThreads(next);
    setActiveThreadId(nextActive);
    persistThreads(next, nextActive);
  };

  const toggleThinking = (id: string): void => {
    setExpandedThinkingIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const toggleToolDetail = (key: string): void => {
    setExpandedToolIds((prev) => {
      const next = new Set(prev);
      if (next.has(key)) next.delete(key);
      else next.add(key);
      return next;
    });
  };

  const prompts = quickPrompts(context);
  const contextLabel = `${context.page} · ${context.dialect.toUpperCase()}`;
  const lastItem = activeThread.items[activeThread.items.length - 1];
  const lastPausedIndex =
    !running && lastItem?.role === "assistant" && lastItem.aborted
      ? activeThread.items.length - 1
      : -1;

  return (
    <div className="ai-root">
      <header className="ai-head">
        <div className="ai-head-identity">
          <span className="ai-title">Assistant</span>
          <span className="ai-context">{contextLabel}</span>
          {context.databaseName ? (
            <span className="ai-db-tag" title={context.databaseName}>
              {context.databaseName}
            </span>
          ) : null}
        </div>
        <div className="ai-head-actions">
          <button
            type="button"
            className="ai-text-btn"
            onClick={() => setThreadsOpen((prev) => !prev)}
          >
            History ({threads.filter((t) => t.items.length > 0).length})
          </button>
          <button
            type="button"
            className="ai-text-btn"
            onClick={createNewThread}
            disabled={running}
          >
            New
          </button>
          <button
            type="button"
            className="ai-text-btn"
            onClick={() => openAssistantSettings(context)}
          >
            Settings
          </button>
          <button
            type="button"
            className="ai-text-btn"
            onClick={() => context.onClose()}
            aria-label="Close assistant"
          >
            Close
          </button>
        </div>
      </header>

      {threadsOpen ? (
        <div className="ai-threads-drawer">
          <div className="ai-threads-head">
            <span>Saved conversations</span>
            <button
              type="button"
              className="ai-text-btn"
              onClick={() => setThreadsOpen(false)}
            >
              Done
            </button>
          </div>
          <div className="ai-threads-list">
            {threads.map((t) => (
              <div
                key={t.id}
                className={`ai-thread-row ${t.id === activeThread.id ? "is-active" : ""}`}
              >
                <button
                  type="button"
                  className="ai-thread-select"
                  disabled={running}
                  onClick={() => {
                    setActiveThreadId(t.id);
                    setThreadsOpen(false);
                    persistThreads(threads, t.id);
                  }}
                >
                  <span className="ai-thread-name">{t.title}</span>
                  <span className="ai-thread-meta">
                    {t.items.length} msg
                  </span>
                </button>
                {threads.length > 1 || t.items.length > 0 ? (
                  <button
                    type="button"
                    className="ai-text-btn"
                    disabled={running}
                    onClick={() => deleteThread(t.id)}
                    aria-label={`Delete ${t.title}`}
                  >
                    Del
                  </button>
                ) : null}
              </div>
            ))}
          </div>
        </div>
      ) : null}

      {config !== null && !ready ? (
        <div className="ai-notice">
          <div className="ai-notice-copy">
            <span className="ai-notice-title">
              {activeModel === null
                ? "No AI provider configured"
                : "API key missing"}
            </span>
            <span className="ai-notice-text">
              {activeModel === null
                ? "Add an AI provider, Base URL, model, and key to start."
                : `${activeModel.providerName ?? activeModel.name} needs an API key.`}
            </span>
          </div>
          <Button
            size="xs"
            variant="outline"
            onClick={() => openAssistantSettings(context)}
          >
            Open settings
          </Button>
        </div>
      ) : null}

      <div className="ai-prompts">
        {prompts.map((prompt) => (
          <button
            key={prompt.label}
            type="button"
            className="ai-prompt"
            disabled={running || !ready}
            onClick={() => void runTurn(prompt.prompt)}
          >
            {prompt.label}
          </button>
        ))}
      </div>

      <div className="ai-scroll">
        {config === null || !threadsLoaded ? (
          <div className="ai-pending">
            <span className="ai-spinner" aria-hidden="true" />
            <span className="ai-pending-label">Loading workspace context</span>
          </div>
        ) : activeThread.items.length === 0 && !running ? (
          <div className="ai-empty">
            <p className="ai-empty-title">SQL Assistant</p>
            <p className="ai-empty-text">
              {context.databaseName !== null
                ? `Active DB: ${context.databaseName}. Inspects tables, plans, read queries, errors, and notes with no step limits.`
                : "Ask about SQL, errors, schema design, or study notes."}
            </p>
          </div>
        ) : (
          <div className="ai-thread">
            {activeThread.items.map((item, idx) => {
              if (item.role === "user") {
                return (
                  <div key={item.id} className="ai-message-user">
                    <p>{item.text}</p>
                  </div>
                );
              }
              if (item.role === "error") {
                return (
                  <div key={item.id} className="ai-message-error">
                    {item.text}
                  </div>
                );
              }
              const thinkingOpen = expandedThinkingIds.has(item.id);
              const sqlBlocks = extractSqlBlocks(item.text);

              return (
                <article key={item.id} className="ai-message">
                  <div className="ai-message-head">
                    <span className="ai-message-role">
                      Assistant
                      {item.aborted ? (
                        <span className="ai-paused-badge">Paused</span>
                      ) : null}
                    </span>
                    <div className="ai-message-meta">
                      {item.aborted && !running ? (
                        <button
                          type="button"
                          className="ai-text-btn is-primary"
                          onClick={() =>
                            void runTurn(CONTINUE_PROMPT, { resumeIndex: idx })
                          }
                        >
                          Continue
                        </button>
                      ) : null}
                      <button
                        type="button"
                        className="ai-text-btn"
                        onClick={() => void copyText(item.text, item.id)}
                      >
                        {copiedKey === item.id ? "Copied" : "Copy"}
                      </button>
                    </div>
                  </div>

                  {item.thinking ? (
                    <div className="ai-thinking">
                      <button
                        type="button"
                        className="ai-thinking-toggle"
                        onClick={() => toggleThinking(item.id)}
                      >
                        <span>
                          Thinking ({item.thinking.length} chars)
                        </span>
                        <span>{thinkingOpen ? "Hide" : "Show"}</span>
                      </button>
                      {thinkingOpen ? (
                        <pre className="ai-thinking-body">{item.thinking}</pre>
                      ) : null}
                    </div>
                  ) : null}

                  {item.tools.length > 0 ? (
                    <div className="ai-tools-list">
                      {item.tools.map((tool, tIdx) => {
                        const key = `${item.id}:${tool.id}:${tIdx}`;
                        const open = expandedToolIds.has(key);
                        return (
                          <div key={key} className="ai-tool-card">
                            <button
                              type="button"
                              className="ai-tool-row"
                              onClick={() => toggleToolDetail(key)}
                            >
                              <span
                                className={`ai-tool-dot ${
                                  tool.status === "error" ? "is-error" : "is-ok"
                                }`}
                              />
                              <span className="ai-tool-name">{tool.label}</span>
                              <span className="ai-tool-chevron">
                                {open ? "−" : "+"}
                              </span>
                            </button>
                            {open && tool.output ? (
                              <pre className="ai-tool-output">{tool.output}</pre>
                            ) : null}
                          </div>
                        );
                      })}
                    </div>
                  ) : null}

                  <Markdown text={item.text} />

                  {sqlBlocks.length > 0 &&
                  (context.applySql || context.runSqlInWorkspace) ? (
                    <div className="ai-sql-actions">
                      {sqlBlocks.map((sql, sIdx) => {
                        const labelSuffix =
                          sqlBlocks.length > 1 ? ` #${sIdx + 1}` : "";
                        const copyId = `${item.id}:sql:${sIdx}`;
                        return (
                          <div key={copyId} className="ai-sql-action-row">
                            <span className="ai-sql-tag">{`SQL${labelSuffix}`}</span>
                            {context.applySql ? (
                              <button
                                type="button"
                                className="ai-action-btn"
                                onClick={() => context.applySql?.(sql, "replace")}
                              >
                                Apply
                              </button>
                            ) : null}
                            {context.applySql && context.page === "editor" ? (
                              <button
                                type="button"
                                className="ai-action-btn"
                                onClick={() => context.applySql?.(sql, "new-tab")}
                              >
                                New tab
                              </button>
                            ) : null}
                            {context.runSqlInWorkspace ? (
                              <button
                                type="button"
                                className="ai-action-btn is-accent"
                                onClick={() => context.runSqlInWorkspace?.(sql)}
                              >
                                Run
                              </button>
                            ) : null}
                            <button
                              type="button"
                              className="ai-action-btn"
                              onClick={() => void copyText(sql, copyId)}
                            >
                              {copiedKey === copyId ? "Copied" : "Copy SQL"}
                            </button>
                          </div>
                        );
                      })}
                    </div>
                  ) : null}
                </article>
              );
            })}

            {running ? (
              <article className="ai-message is-streaming">
                <div className="ai-message-head">
                  <span className="ai-message-role">
                    <span className="ai-spinner" aria-hidden="true" />
                    Streaming
                  </span>
                </div>

                {liveThinking ? (
                  <div className="ai-thinking">
                    <button
                      type="button"
                      className="ai-thinking-toggle"
                      onClick={() => setShowLiveThinking((prev) => !prev)}
                    >
                      <span>Thinking ({liveThinking.length} chars)</span>
                      <span>{showLiveThinking ? "Hide" : "Show"}</span>
                    </button>
                    {showLiveThinking ? (
                      <pre className="ai-thinking-body">{liveThinking}</pre>
                    ) : null}
                  </div>
                ) : null}

                {liveTools.length > 0 ? (
                  <div className="ai-tools-list">
                    {liveTools.map((tool) => (
                      <div key={tool.id} className="ai-tool-card">
                        <div className="ai-tool-row">
                          <span
                            className={`ai-tool-dot ${
                              tool.status === "running"
                                ? "is-running"
                                : tool.status === "error"
                                  ? "is-error"
                                  : "is-ok"
                            }`}
                          />
                          <span className="ai-tool-name">{tool.label}</span>
                        </div>
                      </div>
                    ))}
                  </div>
                ) : null}

                {liveText ? (
                  <div className="ai-streaming-markdown">
                    <Markdown text={liveText} />
                  </div>
                ) : liveTools.length === 0 && !liveThinking ? (
                  <div className="ai-pending-inline">Waiting for response…</div>
                ) : null}
              </article>
            ) : null}
            <div ref={threadEndRef} />
          </div>
        )}
      </div>

      <form
        className="ai-composer"
        onSubmit={(event) => {
          event.preventDefault();
          void runTurn(input);
        }}
      >
        <Textarea
          value={input}
          rows={2}
          placeholder={
            config === null
              ? "Loading models…"
              : ready
                ? lastPausedIndex >= 0
                  ? "Type a follow-up or click Continue…"
                  : "Ask about SQL, schemas, plans, or errors…"
                : "Configure an AI provider first"
          }
          disabled={!ready}
          onChange={(event: React.ChangeEvent<HTMLTextAreaElement>) =>
            setInput(event.target.value)
          }
          onKeyDown={(event: React.KeyboardEvent<HTMLTextAreaElement>) => {
            if (event.key === "Enter" && !event.shiftKey) {
              event.preventDefault();
              if (!running) void runTurn(input);
            } else if (event.key === "Escape" && running) {
              event.preventDefault();
              stopGeneration();
            }
          }}
        />
        <div className="ai-composer-bar">
          {modelOptions.length > 0 && context.onSelectModel ? (
            <select
              aria-label="Active model"
              className="ai-model-select"
              value={activeModel?.id ?? ""}
              disabled={running}
              onChange={(event) => context.onSelectModel?.(event.target.value)}
            >
              {modelOptions.map((m) => (
                <option key={m.id} value={m.id}>
                  {m.name}
                  {m.providerName ? ` · ${m.providerName}` : ""}
                </option>
              ))}
            </select>
          ) : (
            <span className="ai-model-label">
              {activeModel === null
                ? "No model"
                : activeModel.providerName
                  ? `${activeModel.providerName} · ${activeModel.name}`
                  : activeModel.name}
            </span>
          )}
          <div className="ai-composer-buttons">
            {lastPausedIndex >= 0 && input.trim().length === 0 ? (
              <Button
                type="button"
                size="xs"
                variant="outline"
                onClick={() =>
                  void runTurn(CONTINUE_PROMPT, { resumeIndex: lastPausedIndex })
                }
              >
                Continue
              </Button>
            ) : null}
            {running ? (
              <Button
                type="button"
                size="xs"
                variant="outline"
                onClick={stopGeneration}
              >
                Stop
              </Button>
            ) : (
              <Button
                type="submit"
                size="xs"
                disabled={!ready || input.trim().length === 0}
              >
                Send
              </Button>
            )}
          </div>
        </div>
      </form>
    </div>
  );
}
