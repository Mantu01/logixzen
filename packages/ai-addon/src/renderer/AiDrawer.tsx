import * as React from "react";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  runAgentTurn,
  type AssistantPageContext,
} from "../agent/tools";
import {
  isLocalEndpoint,
  type AgentMessage,
  type AiConfigView,
  type AiModelProfileView,
  type ChatTurnRequest,
  type ChatTurnResponse,
} from "../shared/types";
import { getAddonHost, invokeAi } from "./host";

interface ThreadItem {
  id: string;
  role: "user" | "assistant" | "error";
  text: string;
  tools: string[];
}

interface QuickPrompt {
  label: string;
  prompt: string;
}

const MODEL_CHANGED_EVENT = "logixzen:ai-model-changed";
const SETTINGS_PATH = "/settings?tab=assistant";

function quickPrompts(context: AssistantPageContext): QuickPrompt[] {
  switch (context.page) {
    case "editor": {
      const prompts: QuickPrompt[] = [
        { label: "Explain query", prompt: "Explain what the current SQL query does." },
        {
          label: "Optimize",
          prompt: "Suggest index or query optimizations for the current SQL.",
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
        prompt: "List the available tables and draft a clean SQL query for my goal.",
      });
      return prompts;
    }
    case "schema":
      return [
        {
          label: "Explain schema",
          prompt: "Summarize the tables and core entities in this database.",
        },
        {
          label: "Relationships",
          prompt: "Inspect table keys and explain how these tables join.",
        },
        {
          label: "Sample queries",
          prompt: "Suggest three useful analytical queries for this schema.",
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

function openAssistantSettings(): void {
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
  const [thread, setThread] = useState<ThreadItem[]>([]);
  const [history, setHistory] = useState<AgentMessage[]>([]);
  const [input, setInput] = useState("");
  const [running, setRunning] = useState(false);
  const [liveTools, setLiveTools] = useState<string[]>([]);
  const [copiedId, setCopiedId] = useState<string | null>(null);

  const cancelledRef = useRef(false);
  const threadEndRef = useRef<HTMLDivElement | null>(null);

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
    threadEndRef.current?.scrollIntoView({ block: "end" });
  }, [thread.length, liveTools.length]);

  const hasSelectedModel =
    !context.selectedModelId ||
    (config?.modelViews.some((item) => item.id === context.selectedModelId) ??
      false);

  useEffect(() => {
    if (!hasSelectedModel) refreshConfig();
  }, [hasSelectedModel, refreshConfig]);

  const prompts = quickPrompts(context);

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

  const send = async (raw: string): Promise<void> => {
    const prompt = raw.trim();
    if (prompt.length === 0 || running || !ready) return;

    cancelledRef.current = false;
    setRunning(true);
    setLiveTools([]);
    setInput("");

    const tools: string[] = [];
    const userId = `u-${Date.now().toString(36)}`;
    setThread((prev) => [...prev, { id: userId, role: "user", text: prompt, tools: [] }]);

    try {
      const reply = await runAgentTurn({
        userText: prompt,
        history,
        context,
        modelId: activeModel.id,
        callMainTurn: (request: ChatTurnRequest) =>
          invokeAi<ChatTurnResponse>("chat.turn", request),
        onToolBadge: (label) => {
          tools.push(label);
          setLiveTools([...tools]);
        },
        isCancelled: () => cancelledRef.current,
      });

      setThread((prev) => [
        ...prev,
        { id: `a-${Date.now().toString(36)}`, role: "assistant", text: reply, tools },
      ]);
      setHistory((prev) => [
        ...prev,
        { role: "user", content: prompt },
        { role: "assistant", content: reply },
      ]);
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      if (message !== "Cancelled") {
        setThread((prev) => [
          ...prev,
          { id: `e-${Date.now().toString(36)}`, role: "error", text: message, tools },
        ]);
      }
    } finally {
      setLiveTools([]);
      setRunning(false);
    }
  };

  const copyMessage = async (item: ThreadItem): Promise<void> => {
    try {
      await navigator.clipboard.writeText(item.text);
      setCopiedId(item.id);
      window.setTimeout(() => setCopiedId(null), 1600);
    } catch {
      setCopiedId(null);
    }
  };

  const clearThread = (): void => {
    setThread([]);
    setHistory([]);
    setCopiedId(null);
  };

  const contextLabel = `${context.page.charAt(0).toUpperCase()}${context.page.slice(1)} · ${context.dialect.toUpperCase()}`;

  return (
    <div className="ai-root">
      <header className="ai-head">
        <div className="ai-head-identity">
          <span className="ai-title">Assistant</span>
          <span className="ai-context">{contextLabel}</span>
        </div>
        <div className="ai-head-actions">
          {thread.length > 0 ? (
            <button
              type="button"
              className="ai-text-btn"
              onClick={clearThread}
              disabled={running}
            >
              Clear
            </button>
          ) : null}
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
          <Button size="xs" variant="outline" onClick={openAssistantSettings}>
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
            onClick={() => void send(prompt.prompt)}
          >
            {prompt.label}
          </button>
        ))}
      </div>

      <div className="ai-scroll">
        {config === null ? (
          <div className="ai-pending">
            <span className="ai-spinner" aria-hidden="true" />
            <span className="ai-pending-label">Loading model settings</span>
          </div>
        ) : thread.length === 0 && !running ? (
          <div className="ai-empty">
            <p className="ai-empty-title">Grounded in your workspace</p>
            <p className="ai-empty-text">
              {context.databaseName !== null
                ? `Context: ${context.databaseName}. Ask about SQL, errors, schema, or the active note.`
                : "Ask about SQL, errors, schema, or the active note."}
            </p>
          </div>
        ) : (
          <div className="ai-thread">
            {thread.map((item) => {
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
              return (
                <article key={item.id} className="ai-message">
                  <div className="ai-message-head">
                    <span className="ai-message-role">Assistant</span>
                    <div className="ai-message-meta">
                      {item.tools.map((tool, index) => (
                        <span key={`${tool}-${index}`} className="ai-tool">
                          {tool}
                        </span>
                      ))}
                      <button
                        type="button"
                        className="ai-text-btn"
                        onClick={() => void copyMessage(item)}
                      >
                        {copiedId === item.id ? "Copied" : "Copy"}
                      </button>
                    </div>
                  </div>
                  <Markdown text={item.text} />
                </article>
              );
            })}

            {running ? (
              <div className="ai-pending">
                <span className="ai-spinner" aria-hidden="true" />
                <span className="ai-pending-label">Working</span>
                {liveTools.map((tool, index) => (
                  <span key={`${tool}-${index}`} className="ai-tool">
                    {tool}
                  </span>
                ))}
              </div>
            ) : null}
            <div ref={threadEndRef} />
          </div>
        )}
      </div>

      <form
        className="ai-composer"
        onSubmit={(event) => {
          event.preventDefault();
          void send(input);
        }}
      >
        <Textarea
          value={input}
          rows={2}
          placeholder={
            config === null
              ? "Loading models…"
              : ready
                ? "Ask about SQL, schema, or errors…"
                : "Configure an AI provider first"
          }
          disabled={running || !ready}
          onChange={(event: React.ChangeEvent<HTMLTextAreaElement>) =>
            setInput(event.target.value)
          }
          onKeyDown={(event: React.KeyboardEvent<HTMLTextAreaElement>) => {
            if (event.key === "Enter" && !event.shiftKey) {
              event.preventDefault();
              void send(input);
            }
          }}
        />
        <div className="ai-composer-bar">
          <span className="ai-model-label">
            {activeModel === null
              ? "No model"
              : activeModel.providerName
                ? `${activeModel.providerName} · ${activeModel.name}`
                : activeModel.name}
          </span>
          {running ? (
            <Button
              type="button"
              size="xs"
              variant="outline"
              onClick={() => {
                cancelledRef.current = true;
              }}
            >
              Stop
            </Button>
          ) : (
            <Button type="submit" size="xs" disabled={!ready || input.trim().length === 0}>
              Send
            </Button>
          )}
        </div>
      </form>
    </div>
  );
}
