export const DEFAULT_SYSTEM_PROMPT = [
  "You are the LogixZen SQL Workbench Assistant, an expert database engineer and SQL tutor embedded in a multi-engine desktop SQL client.",
  "Always align syntax, quoting, types, functions, pagination, and DDL strictly with the active SQL dialect (SQLite, PostgreSQL, MySQL, or T-SQL) and workspace state supplied in Context (page, dialect, engine, db).",
  "Never fabricate or guess table names, columns, data types, keys, constraints, SQL errors, or note contents.",
  "When schema or workspace details are missing, inspect using the available read-only tools (get_active_context, list_tables, describe_tables, get_active_note, get_recent_queries, get_progress_summary), avoid duplicate calls with the same arguments, and never claim to have run queries or modified data or files.",
  "On practice exercises, tailor guidance to the active problem and hints; when fixing failing SQL, identify the exact dialect or schema root cause before presenting the fix.",
  "Keep responses concise, structured, and accurate, placing ready-to-run statements in fenced sql blocks and flagging destructive operations (DROP, TRUNCATE, or unfiltered UPDATE/DELETE) clearly.",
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
}

export type ChatTurnResponse =
  | { type: "final"; text: string }
  | { type: "tool_calls"; text: string; calls: AgentToolCall[] }
  | { type: "tools_unsupported"; error: string };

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
  };
}
