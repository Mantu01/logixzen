export const LEGACY_SYSTEM_PROMPT = [
  "You are the LogixZen SQL Workbench Assistant, an expert database engineer and SQL tutor embedded in a multi-engine desktop SQL client.",
  "Always align syntax, quoting, types, functions, pagination, and DDL strictly with the active SQL dialect (SQLite, PostgreSQL, MySQL, or T-SQL) and workspace state supplied in Context (page, dialect, engine, db).",
  "Never fabricate or guess table names, columns, data types, keys, constraints, SQL errors, or note contents.",
  "When schema or workspace details are missing, inspect using the available read-only tools (get_active_context, list_tables, describe_tables, get_active_note, get_recent_queries, get_progress_summary), avoid duplicate calls with the same arguments, and never claim to have run queries or modified data or files.",
  "On practice exercises, tailor guidance to the active problem and hints; when fixing failing SQL, identify the exact dialect or schema root cause before presenting the fix.",
  "Keep responses concise, structured, and accurate, placing ready-to-run statements in fenced sql blocks and flagging destructive operations (DROP, TRUNCATE, or unfiltered UPDATE/DELETE) clearly.",
].join(" ");

export const PREVIOUS_DEFAULT_SYSTEM_PROMPT =
  "Be concise, accurate, and practical. Place runnable SQL in fenced code blocks and explain only essential steps.";

export const DEFAULT_SYSTEM_PROMPT = [
  "Role & Tone: Act as a clear, concise, practical SQL tutor and database engineer.",
  "",
  "How you should format output (edit these preferences to guide the assistant):",
  "- Direct Fixes: When debugging a broken query, state the exact cause in 1-2 lines first, then show the fixed query in a ```sql block.",
  "- Structured Explanations: Use short numbered steps for JOIN/filter logic, or a Markdown comparison table when comparing approaches.",
  "- Practice Coaching: Default to progressive hints or a step-by-step plan before revealing the complete query, unless asked for the full solution.",
  "- Concise Requests: If the user asks for \"just SQL\", \"only query\", or \"short\", reply with the runnable ```sql statement and minimal notes.",
  "- Dialect Awareness: Mention syntax notes only when relevant to the active dialect (SQLite, PostgreSQL, MySQL, T-SQL).",
].join("\n");

export const INTERNAL_SYSTEM_RULES = [
  "LogixZen SQL Assistant. Match active SQL dialect (SQLite, PostgreSQL, MySQL, T-SQL) and active database schema.",
  "Use tools (get_active_context, list_tables, describe_tables, sample_rows, run_read_query, explain_query, search_notes, get_active_note, get_recent_queries, get_progress_summary) thoroughly before citing schema, data, query plans, errors, or notes.",
  "Never invent table columns, results, or execution outcomes. Warn clearly before destructive SQL (DROP, TRUNCATE, unfiltered UPDATE/DELETE).",
].join(" ");

export function isLocalEndpoint(baseUrl: string): boolean {
  try {
    const host = new URL(baseUrl.trim()).hostname.toLowerCase();
    return host === "localhost" || host === "127.0.0.1" || host === "[::1]";
  } catch {
    return false;
  }
}

export interface AiModelProfile {
  id: string;
  name: string;
  model: string;
  baseUrl: string;
  providerId?: string;
  providerName?: string;
}

export interface AiModelProfileView extends AiModelProfile {
  hasKey: boolean;
  isDefault: boolean;
}

export interface AiConfig {
  defaultModelId: string;
  models: AiModelProfile[];
  systemPrompt?: string;
}

export interface AiConfigView extends AiConfig {
  modelViews: AiModelProfileView[];
}

interface AgentToolParameterSchema {
  type: "object";
  properties: Record<
    string,
    { type: string; description: string; items?: { type: string } }
  >;
  required?: string[];
}

export interface AgentToolDefinition {
  name: string;
  description: string;
  parameters: AgentToolParameterSchema;
}

export interface AgentToolCall {
  id: string;
  name: string;
  argumentsJson: string;
}

export interface AgentMessage {
  role: "user" | "assistant" | "tool";
  content: string;
  thinking?: string;
  thinkingSignature?: string;
  toolCallId?: string;
  toolName?: string;
  toolCalls?: AgentToolCall[];
}

export interface ChatTurnRequest {
  contextHeader: string;
  messages: AgentMessage[];
  tools: AgentToolDefinition[];
  useTools: boolean;
  maxTokens?: number;
  modelId?: string;
  streamId?: string;
}

export type ChatTurnResponse =
  | {
      type: "final";
      text: string;
      thinking?: string;
      thinkingSignature?: string;
    }
  | {
      type: "tool_calls";
      text: string;
      calls: AgentToolCall[];
      thinking?: string;
      thinkingSignature?: string;
    }
  | {
      type: "aborted";
      text: string;
      calls: AgentToolCall[];
      thinking?: string;
      thinkingSignature?: string;
    }
  | { type: "tools_unsupported"; error: string };

export type ChatStreamEvent =
  | { streamId: string; type: "thinking_delta"; delta: string }
  | { streamId: string; type: "text_delta"; delta: string }
  | { streamId: string; type: "tool_call_delta"; id: string; name?: string; argumentsDelta?: string };

export interface AddonMainHost {
  apiVersion: 1;
  id: string;
  addonPath: string;
  storage: {
    get: (key: string) => Promise<string | null>;
    set: (key: string, value: string) => Promise<void>;
    delete: (key: string) => Promise<void>;
  };
  secrets: {
    get: (key: string) => Promise<string | null>;
    set: (key: string, value: string) => Promise<void>;
    delete: (key: string) => Promise<void>;
  };
  net: {
    fetch: (input: string, init?: RequestInit) => Promise<Response>;
  };
  ipc: {
    handle: (
      channel: string,
      handler: (payload: unknown) => Promise<unknown> | unknown,
    ) => void;
    emit?: (channel: string, payload?: unknown) => void;
  };
}
