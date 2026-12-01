export interface AiModelProfile {
  id: string;
  name: string;
  model: string;
  baseUrl: string;
}

export interface AiModelProfileView extends AiModelProfile {
  hasKey: boolean;
  isDefault: boolean;
}

export interface AiConfig {
  defaultModelId: string;
  models: AiModelProfile[];
}

export interface AiConfigView extends AiConfig {
  modelViews: AiModelProfileView[];
}

export interface AgentToolParameterSchema {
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
