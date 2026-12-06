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
  type AiProcessStep,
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
  steps?: AiProcessStep[];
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
  deepThinking?: boolean;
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
    title: "New conversation",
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
      title: typeof t.title === "string" && t.title.trim() ? t.title : "New conversation",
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
  return {
    activeId,
    deepThinking: obj.deepThinking === true,
    threads,
  };
}

function legacyStepsFromItem(item: ThreadItem): AiProcessStep[] {
  if (Array.isArray(item.steps) && item.steps.length > 0) {
    return item.steps;
  }
  const steps: AiProcessStep[] = [];
  if (item.thinking) {
    steps.push({
      id: `${item.id}:thinking`,
      kind: "thinking",
      title: "Reasoning",
      status: "done",
      detail: item.thinking,
    });
  }
  for (const tool of item.tools) {
    steps.push({
      id: tool.id,
      kind: "tool",
      title: tool.label,
      status: tool.status,
      ...(tool.output ? { output: tool.output } : {}),
    });
  }
  return steps;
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

function PlusIcon(): React.ReactElement {
  return (
    <svg width="13" height="13" viewBox="0 0 16 16" fill="none" aria-hidden="true">
      <path d="M8 3v10M3 8h10" stroke="currentColor" strokeWidth="1.5" strokeLinecap="square" />
    </svg>
  );
}

function CloseIcon(): React.ReactElement {
  return (
    <svg width="13" height="13" viewBox="0 0 16 16" fill="none" aria-hidden="true">
      <path d="M4 4l8 8M12 4l-8 8" stroke="currentColor" strokeWidth="1.5" strokeLinecap="square" />
    </svg>
  );
}

function HistoryIcon(): React.ReactElement {
  return (
    <svg width="13" height="13" viewBox="0 0 16 16" fill="none" aria-hidden="true">
      <path d="M2.5 3.5h11M2.5 8h11M2.5 12.5h7" stroke="currentColor" strokeWidth="1.4" strokeLinecap="square" />
    </svg>
  );
}

function SettingsIcon(): React.ReactElement {
  return (
    <svg width="13" height="13" viewBox="0 0 16 16" fill="none" aria-hidden="true">
      <circle cx="8" cy="8" r="2.2" stroke="currentColor" strokeWidth="1.3" />
      <path d="M8 2.2v1.6M8 12.2v1.6M2.2 8h1.6M12.2 8h1.6M3.9 3.9l1.1 1.1M11 11l1.1 1.1M12.1 3.9L11 5M5 11l-1.1 1.1" stroke="currentColor" strokeWidth="1.3" strokeLinecap="square" />
    </svg>
  );
}

function DotsIcon(): React.ReactElement {
  return (
    <svg width="13" height="13" viewBox="0 0 16 16" fill="currentColor" aria-hidden="true">
      <circle cx="3.5" cy="8" r="1.2" />
      <circle cx="8" cy="8" r="1.2" />
      <circle cx="12.5" cy="8" r="1.2" />
    </svg>
  );
}

function ChevronIcon({ down }: { down: boolean }): React.ReactElement {
  return (
    <svg
      width="11"
      height="11"
      viewBox="0 0 16 16"
      fill="none"
      aria-hidden="true"
      style={{ transform: down ? "rotate(90deg)" : "none", transition: "transform 120ms ease" }}
    >
      <path d="M6 3.5L10.5 8 6 12.5" stroke="currentColor" strokeWidth="1.5" strokeLinecap="square" />
    </svg>
  );
}

function stepKindLabel(kind: AiProcessStep["kind"]): string {
  if (kind === "tool") return "TOOL";
  if (kind === "observation") return "CHECK";
  return "THOUGHT";
}

function ProcessAccordion({
  scopeId,
  steps,
  streaming,
  open,
  onToggleOpen,
  expandedStepIds,
  onToggleStep,
}: {
  scopeId: string;
  steps: AiProcessStep[];
  streaming: boolean;
  open: boolean;
  onToggleOpen: () => void;
  expandedStepIds: Set<string>;
  onToggleStep: (key: string) => void;
}): React.ReactElement | null {
  if (steps.length === 0) return null;

  const hasError = steps.some((s) => s.status === "error");
  const isRunning = streaming || steps.some((s) => s.status === "running");
  const label = streaming
    ? `Thinking · ${steps.length} ${steps.length === 1 ? "step" : "steps"}`
    : `Thinking · ${steps.length} ${steps.length === 1 ? "step" : "steps"}`;

  return (
    <div className="ai-process">
      <button
        type="button"
        className="ai-process-toggle"
        aria-expanded={open}
        onClick={onToggleOpen}
      >
        <span className="ai-process-left">
          {isRunning ? (
            <span className="ai-spinner" aria-hidden="true" />
          ) : (
            <span
              className={`ai-step-dot ${hasError ? "is-error" : "is-ok"}`}
              aria-hidden="true"
            />
          )}
          <span className="ai-process-title">{label}</span>
        </span>
        <ChevronIcon down={open} />
      </button>

      {open ? (
        <div className="ai-steps-list">
          {steps.map((step, index) => {
            const stepKey = `${scopeId}:${step.id}:${index}`;
            const hasBody = Boolean(step.detail || step.input || step.output);
            const stepOpen = expandedStepIds.has(stepKey);

            return (
              <div key={stepKey} className="ai-step-card">
                <button
                  type="button"
                  className="ai-step-row"
                  disabled={!hasBody}
                  aria-expanded={hasBody ? stepOpen : undefined}
                  onClick={() => hasBody && onToggleStep(stepKey)}
                >
                  <span
                    className={`ai-step-dot ${
                      step.status === "running"
                        ? "is-running"
                        : step.status === "error"
                          ? "is-error"
                          : "is-ok"
                    }`}
                  />
                  <span className="ai-step-kind">{stepKindLabel(step.kind)}</span>
                  <span className="ai-step-title">{step.title}</span>
                  {hasBody ? (
                    <span className="ai-step-chevron">{stepOpen ? "−" : "+"}</span>
                  ) : null}
                </button>
                {hasBody && stepOpen ? (
                  <div className="ai-step-body">
                    {step.detail ? (
                      <pre className="ai-step-pre">{step.detail}</pre>
                    ) : null}
                    {step.input ? (
                      <div className="ai-step-section">
                        <span className="ai-step-label">Arguments</span>
                        <pre className="ai-step-pre">{step.input}</pre>
                      </div>
                    ) : null}
                    {step.output ? (
                      <div className="ai-step-section">
                        <span className="ai-step-label">Result</span>
                        <pre className="ai-step-pre">{step.output}</pre>
                      </div>
                    ) : null}
                  </div>
                ) : null}
              </div>
            );
          })}
        </div>
      ) : null}
    </div>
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
  const [sidebarOpen, setSidebarOpen] = useState(false);
  const [openMenuThreadId, setOpenMenuThreadId] = useState<string | null>(null);
  const [renamingThreadId, setRenamingThreadId] = useState<string | null>(null);
  const [renameDraft, setRenameDraft] = useState("");
  const [deepThinking, setDeepThinking] = useState(false);
  const [modelMenuOpen, setModelMenuOpen] = useState(false);

  const [input, setInput] = useState("");
  const [running, setRunning] = useState(false);
  const [liveThinking, setLiveThinking] = useState("");
  const [liveText, setLiveText] = useState("");
  const [liveSteps, setLiveSteps] = useState<AiProcessStep[]>([]);
  const [liveProcessOpen, setLiveProcessOpen] = useState(true);
  const [expandedProcessIds, setExpandedProcessIds] = useState<Set<string>>(
    () => new Set(),
  );
  const [expandedStepIds, setExpandedStepIds] = useState<Set<string>>(
    () => new Set(),
  );

  const cancelledRef = useRef(false);
  const activeStreamIdRef = useRef<string | null>(null);
  const liveThinkingRef = useRef("");
  const liveTextRef = useRef("");
  const threadEndRef = useRef<HTMLDivElement | null>(null);
  const modelDropdownRef = useRef<HTMLDivElement | null>(null);

  const activeThread = useMemo(
    () => threads.find((t) => t.id === activeThreadId) ?? threads[0]!,
    [threads, activeThreadId],
  );

  const persistThreads = useCallback(
    (
      nextThreads: StoredThread[],
      nextActiveId: string,
      nextDeepThinking = deepThinking,
    ) => {
      void invokeAi("threads.set", {
        activeId: nextActiveId,
        deepThinking: nextDeepThinking,
        threads: nextThreads,
      }).catch(() => undefined);
    },
    [deepThinking],
  );

  useEffect(() => {
    void invokeAi<unknown>("threads.get")
      .then((raw) => {
        const parsed = sanitizeStoredThreads(raw);
        if (parsed !== null) {
          setThreads(parsed.threads);
          setActiveThreadId(parsed.activeId);
          setDeepThinking(parsed.deepThinking === true);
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
    if (!modelMenuOpen) return;
    const onPointerDown = (event: MouseEvent): void => {
      if (
        modelDropdownRef.current &&
        !modelDropdownRef.current.contains(event.target as Node)
      ) {
        setModelMenuOpen(false);
      }
    };
    const onKeyDown = (event: KeyboardEvent): void => {
      if (event.key === "Escape") setModelMenuOpen(false);
    };
    window.addEventListener("mousedown", onPointerDown);
    window.addEventListener("keydown", onKeyDown);
    return () => {
      window.removeEventListener("mousedown", onPointerDown);
      window.removeEventListener("keydown", onKeyDown);
    };
  }, [modelMenuOpen]);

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
  }, [activeThread.items.length, liveSteps.length, liveText, liveThinking]);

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

  const toggleDeepThinking = (): void => {
    if (running) return;
    const next = !deepThinking;
    setDeepThinking(next);
    persistThreads(threads, activeThread.id, next);
  };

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
    setLiveSteps([]);
    setLiveProcessOpen(true);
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

    let latestSteps: AiProcessStep[] = [];
    const collectedTools: AgentToolStep[] = [];
    const baseTools = baseItem?.tools ?? [];
    const baseSteps = baseItem ? legacyStepsFromItem(baseItem) : [];

    try {
      const outcome = await runAgentSession({
        userText: prompt,
        history: activeThread.history,
        context,
        modelId: activeModel.id,
        streamId,
        deepThinking,
        callMainTurn: (request: ChatTurnRequest) =>
          invokeAi<ChatTurnResponse>("chat.turn", request),
        onToolStep: (step) => {
          const existingIdx = collectedTools.findIndex((s) => s.id === step.id);
          if (existingIdx >= 0) collectedTools[existingIdx] = step;
          else collectedTools.push(step);
        },
        onProcessStep: (steps) => {
          latestSteps = steps;
          setLiveSteps(steps);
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
      const finalSteps =
        outcome.processSteps.length > 0 ? outcome.processSteps : latestSteps;
      const mergedSteps = isResume ? [...baseSteps, ...finalSteps] : finalSteps;
      const wasAborted = outcome.status === "aborted";

      if (mergedText || mergedThinking || mergedSteps.length > 0 || !wasAborted) {
        const assistantItem: ThreadItem = {
          id: baseItem?.id ?? createId("a"),
          role: "assistant",
          text: mergedText || (wasAborted ? "(Paused before output)" : "(Empty response)"),
          ...(mergedThinking ? { thinking: mergedThinking } : {}),
          tools: mergedTools,
          ...(mergedSteps.length > 0 ? { steps: mergedSteps } : {}),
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
              ...(latestSteps.length > 0 ? { steps: latestSteps } : {}),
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
      setLiveSteps([]);
      setRunning(false);
    }
  };

  const createNewThread = (): void => {
    if (running) return;
    const fresh = emptyThread();
    const next = [fresh, ...threads.filter((t) => t.items.length > 0)];
    setThreads(next);
    setActiveThreadId(fresh.id);
    setSidebarOpen(false);
    setOpenMenuThreadId(null);
    setRenamingThreadId(null);
    persistThreads(next, fresh.id);
  };

  const commitRename = (id: string): void => {
    const trimmed = renameDraft.trim();
    if (trimmed.length > 0) {
      const next = threads.map((t) => (t.id === id ? { ...t, title: trimmed } : t));
      setThreads(next);
      persistThreads(next, activeThread.id);
    }
    setRenamingThreadId(null);
    setRenameDraft("");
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
    setOpenMenuThreadId(null);
    persistThreads(next, nextActive);
  };

  const toggleProcess = (id: string): void => {
    setExpandedProcessIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const toggleStep = (key: string): void => {
    setExpandedStepIds((prev) => {
      const next = new Set(prev);
      if (next.has(key)) next.delete(key);
      else next.add(key);
      return next;
    });
  };

  const prompts = quickPrompts(context);
  const lastItem = activeThread.items[activeThread.items.length - 1];
  const lastPausedIndex =
    !running && lastItem?.role === "assistant" && lastItem.aborted
      ? activeThread.items.length - 1
      : -1;

  const liveStreamingSteps = useMemo<AiProcessStep[]>(() => {
    if (!liveThinking) return liveSteps;
    const hasStreamingThought = liveSteps.some(
      (s) => s.kind === "thinking" && s.detail === liveThinking,
    );
    if (hasStreamingThought) return liveSteps;
    return [
      ...liveSteps,
      {
        id: "live-thought",
        kind: "thinking",
        title: "Reasoning",
        status: "running",
        detail: liveThinking,
      },
    ];
  }, [liveSteps, liveThinking]);

  return (
    <div className="ai-root">
      <header className="ai-head">
        <div className="ai-head-identity">
          <button
            type="button"
            className={`ai-icon-btn ${sidebarOpen ? "is-active" : ""}`}
            onClick={() => {
              setSidebarOpen((prev) => !prev);
              setOpenMenuThreadId(null);
            }}
            aria-label="Conversation history"
            title="History"
          >
            <HistoryIcon />
          </button>
          <span className="ai-title">Assistant</span>
        </div>
        <div className="ai-head-actions">
          <button
            type="button"
            className="ai-icon-btn"
            onClick={createNewThread}
            disabled={running}
            aria-label="New conversation"
            title="New conversation"
          >
            <PlusIcon />
          </button>
          <button
            type="button"
            className="ai-icon-btn"
            onClick={() => context.onClose()}
            aria-label="Close assistant"
            title="Close"
          >
            <CloseIcon />
          </button>
        </div>
      </header>

      {sidebarOpen ? (
        <div
          className="ai-sidebar-backdrop"
          onClick={() => {
            setSidebarOpen(false);
            setOpenMenuThreadId(null);
            setRenamingThreadId(null);
          }}
        >
          <aside
            className="ai-sidebar"
            onClick={(event) => event.stopPropagation()}
            aria-label="Assistant navigation"
          >
            <div className="ai-sidebar-head">
              <span>History</span>
              <button
                type="button"
                className="ai-icon-btn"
                onClick={() => setSidebarOpen(false)}
                aria-label="Close history sidebar"
              >
                <CloseIcon />
              </button>
            </div>
            <div className="ai-sidebar-actions">
              <button
                type="button"
                className="ai-sidebar-action"
                onClick={createNewThread}
                disabled={running}
              >
                <PlusIcon />
                <span>New conversation</span>
              </button>
              <button
                type="button"
                className="ai-sidebar-action"
                onClick={() => {
                  setSidebarOpen(false);
                  openAssistantSettings(context);
                }}
              >
                <SettingsIcon />
                <span>Settings</span>
              </button>
            </div>
            <div className="ai-threads-list">
              {threads.map((t) => {
                const menuOpen = openMenuThreadId === t.id;
                const renaming = renamingThreadId === t.id;
                return (
                  <div
                    key={t.id}
                    className={`ai-thread-row ${t.id === activeThread.id ? "is-active" : ""}`}
                  >
                    {renaming ? (
                      <input
                        autoFocus
                        className="ai-thread-rename"
                        value={renameDraft}
                        onChange={(event) => setRenameDraft(event.target.value)}
                        onBlur={() => commitRename(t.id)}
                        onKeyDown={(event) => {
                          if (event.key === "Enter") {
                            event.preventDefault();
                            commitRename(t.id);
                          } else if (event.key === "Escape") {
                            setRenamingThreadId(null);
                            setRenameDraft("");
                          }
                        }}
                      />
                    ) : (
                      <button
                        type="button"
                        className="ai-thread-select"
                        disabled={running}
                        onClick={() => {
                          setActiveThreadId(t.id);
                          setSidebarOpen(false);
                          setOpenMenuThreadId(null);
                          persistThreads(threads, t.id);
                        }}
                      >
                        <span className="ai-thread-name">{t.title}</span>
                      </button>
                    )}

                    {!renaming ? (
                      <div className="ai-thread-menu-wrap">
                        <button
                          type="button"
                          className="ai-icon-btn"
                          disabled={running}
                          aria-label={`Thread actions for ${t.title}`}
                          onClick={() =>
                            setOpenMenuThreadId((prev) =>
                              prev === t.id ? null : t.id,
                            )
                          }
                        >
                          <DotsIcon />
                        </button>
                        {menuOpen ? (
                          <div className="ai-thread-popover">
                            <button
                              type="button"
                              className="ai-popover-item"
                              onClick={() => {
                                setOpenMenuThreadId(null);
                                setRenamingThreadId(t.id);
                                setRenameDraft(t.title);
                              }}
                            >
                              Rename
                            </button>
                            <button
                              type="button"
                              className="ai-popover-item is-danger"
                              onClick={() => deleteThread(t.id)}
                            >
                              Delete
                            </button>
                          </div>
                        ) : null}
                      </div>
                    ) : null}
                  </div>
                );
              })}
            </div>
          </aside>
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
                ? `Active DB: ${context.databaseName}. Inspects schema, query plans, sample rows, errors, and notes.`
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
              const steps = legacyStepsFromItem(item);
              const processOpen = expandedProcessIds.has(item.id);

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
                    </div>
                  </div>

                  <ProcessAccordion
                    scopeId={item.id}
                    steps={steps}
                    streaming={false}
                    open={processOpen}
                    onToggleOpen={() => toggleProcess(item.id)}
                    expandedStepIds={expandedStepIds}
                    onToggleStep={toggleStep}
                  />

                  <Markdown text={item.text} />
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

                <ProcessAccordion
                  scopeId="live"
                  steps={liveStreamingSteps}
                  streaming
                  open={liveProcessOpen}
                  onToggleOpen={() => setLiveProcessOpen((prev) => !prev)}
                  expandedStepIds={expandedStepIds}
                  onToggleStep={toggleStep}
                />

                {liveText ? (
                  <div className="ai-streaming-markdown">
                    <Markdown text={liveText} />
                  </div>
                ) : liveStreamingSteps.length === 0 ? (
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
          <div className="ai-composer-left">
            {modelOptions.length > 0 && context.onSelectModel ? (
              <div className="ai-model-dropdown" ref={modelDropdownRef}>
                <button
                  type="button"
                  aria-label="Active model"
                  aria-expanded={modelMenuOpen}
                  className="ai-model-trigger"
                  disabled={running}
                  onClick={() => setModelMenuOpen((prev) => !prev)}
                >
                  <span className="ai-model-trigger-name">
                    {activeModel?.name ?? "Select model"}
                  </span>
                  <ChevronIcon down={modelMenuOpen} />
                </button>
                {modelMenuOpen ? (
                  <div className="ai-model-menu" role="listbox">
                    {modelOptions.map((m) => (
                      <button
                        key={m.id}
                        type="button"
                        role="option"
                        aria-selected={m.id === activeModel?.id}
                        className={`ai-model-option ${
                          m.id === activeModel?.id ? "is-selected" : ""
                        }`}
                        onClick={() => {
                          context.onSelectModel?.(m.id);
                          setModelMenuOpen(false);
                        }}
                      >
                        <span className="ai-model-option-name">{m.name}</span>
                        {m.providerName ? (
                          <span className="ai-model-option-provider">
                            {m.providerName}
                          </span>
                        ) : null}
                      </button>
                    ))}
                  </div>
                ) : null}
              </div>
            ) : (
              <span className="ai-model-label">
                {activeModel === null ? "No model" : activeModel.name}
              </span>
            )}

            <button
              type="button"
              aria-pressed={deepThinking}
              disabled={running}
              onClick={toggleDeepThinking}
              className={`ai-deep-btn ${deepThinking ? "is-active" : ""}`}
              title="Enable deep verification and multi-step reasoning"
            >
              Deep Think: {deepThinking ? "On" : "Off"}
            </button>
          </div>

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
