import type {
  AddonMainHost,
  AgentMessage,
  AgentToolCall,
  AgentToolDefinition,
  AiModelProfile,
  ChatTurnRequest,
  ChatTurnResponse,
} from "../shared/types";

type WireFormat = "openai" | "anthropic";

const SYSTEM_PROMPT = [
  "You are a concise SQL workbench assistant inside LogixZen.",
  "Always respect the active SQL dialect shown in Context.",
  "Call read-only context tools only for schema, SQL, errors, or notes you have not read yet.",
  "Never invent table names, column names, or error details. Give direct SQL fixes and clear explanations.",
].join(" ");

const MAX_TURNS = 12;
const MAX_MESSAGE_CHARS = 8192;
const DEFAULT_MAX_TOKENS = 1024;

function isLocalHost(host: string): boolean {
  return host === "localhost" || host === "127.0.0.1" || host === "[::1]";
}

function parseBaseUrl(raw: string): URL {
  let parsed: URL;
  try {
    parsed = new URL(raw.trim());
  } catch {
    throw new Error(`Invalid Base URL "${raw}".`);
  }
  if (parsed.protocol === "https:") return parsed;
  if (parsed.protocol === "http:" && isLocalHost(parsed.hostname.toLowerCase())) {
    return parsed;
  }
  throw new Error(
    "Base URL must use https:// or http:// on localhost only.",
  );
}

export function wireFormatFor(baseUrl: string): WireFormat {
  try {
    const parsed = new URL(baseUrl.trim());
    const path = parsed.pathname.toLowerCase().replace(/\/+$/, "");
    if (parsed.hostname.toLowerCase().includes("anthropic.com")) {
      return "anthropic";
    }
    if (path.endsWith("/messages")) return "anthropic";
  } catch {}
  return "openai";
}

export function isLocalEndpoint(baseUrl: string): boolean {
  try {
    return isLocalHost(new URL(baseUrl.trim()).hostname.toLowerCase());
  } catch {
    return false;
  }
}

export function resolveEndpoint(profile: AiModelProfile): {
  url: string;
  format: WireFormat;
} {
  const parsed = parseBaseUrl(profile.baseUrl);
  const trimmed = parsed.pathname.replace(/\/+$/, "");
  const format = wireFormatFor(profile.baseUrl);
  if (format === "anthropic") {
    parsed.pathname =
      trimmed.length === 0
        ? "/v1/messages"
        : trimmed.endsWith("/messages")
          ? trimmed
          : `${trimmed}/messages`;
  } else {
    parsed.pathname =
      trimmed.length === 0
        ? "/v1/chat/completions"
        : trimmed.endsWith("/chat/completions")
          ? trimmed
          : `${trimmed}/chat/completions`;
  }
  parsed.search = "";
  parsed.hash = "";
  return { url: parsed.toString(), format };
}

function trimContent(text: string): string {
  return text.length > MAX_MESSAGE_CHARS
    ? `${text.slice(0, MAX_MESSAGE_CHARS)}\n[truncated]`
    : text;
}

function normalizeMessages(
  contextHeader: string,
  messages: AgentMessage[],
): AgentMessage[] {
  return messages.slice(-MAX_TURNS).map((msg, index) => {
    const content =
      index === 0 && msg.role === "user" && contextHeader.trim().length > 0
        ? `[Context: ${contextHeader.trim()}]\n${msg.content}`
        : msg.content;
    return { ...msg, content: trimContent(content) };
  });
}

function parseErrorMessage(raw: string, status: number): string {
  try {
    const parsed = JSON.parse(raw) as {
      error?: { message?: string } | string;
      message?: string;
    };
    if (typeof parsed.error === "string") return parsed.error;
    if (typeof parsed.error?.message === "string") return parsed.error.message;
    if (typeof parsed.message === "string") return parsed.message;
  } catch {}
  return `HTTP ${status}: ${raw.slice(0, 240) || "Request failed"}`;
}

function toOpenAiTools(tools: AgentToolDefinition[]): unknown[] {
  return tools.map((tool) => ({
    type: "function",
    function: {
      name: tool.name,
      description: tool.description,
      parameters: tool.parameters,
    },
  }));
}

function toAnthropicTools(tools: AgentToolDefinition[]): unknown[] {
  return tools.map((tool) => ({
    name: tool.name,
    description: tool.description,
    input_schema: tool.parameters,
  }));
}

function toOpenAiMessages(messages: AgentMessage[]): unknown[] {
  const out: unknown[] = [{ role: "system", content: SYSTEM_PROMPT }];
  for (const msg of messages) {
    if (msg.role === "tool") {
      out.push({
        role: "tool",
        tool_call_id: msg.toolCallId ?? "tool_call",
        content: msg.content,
      });
    } else if (
      msg.role === "assistant" &&
      msg.toolCalls !== undefined &&
      msg.toolCalls.length > 0
    ) {
      out.push({
        role: "assistant",
        content: msg.content || null,
        tool_calls: msg.toolCalls.map((call) => ({
          id: call.id,
          type: "function",
          function: { name: call.name, arguments: call.argumentsJson },
        })),
      });
    } else {
      out.push({ role: msg.role, content: msg.content });
    }
  }
  return out;
}

function toAnthropicMessages(messages: AgentMessage[]): unknown[] {
  const out: unknown[] = [];
  for (const msg of messages) {
    if (msg.role === "tool") {
      out.push({
        role: "user",
        content: [
          {
            type: "tool_result",
            tool_use_id: msg.toolCallId ?? "tool_use",
            content: msg.content,
          },
        ],
      });
    } else if (
      msg.role === "assistant" &&
      msg.toolCalls !== undefined &&
      msg.toolCalls.length > 0
    ) {
      const blocks: unknown[] = [];
      if (msg.content.length > 0) {
        blocks.push({ type: "text", text: msg.content });
      }
      for (const call of msg.toolCalls) {
        let input: unknown = {};
        try {
          input = JSON.parse(call.argumentsJson || "{}");
        } catch {}
        blocks.push({ type: "tool_use", id: call.id, name: call.name, input });
      }
      out.push({ role: "assistant", content: blocks });
    } else {
      out.push({ role: msg.role, content: msg.content });
    }
  }
  return out;
}

function authHeaders(
  format: WireFormat,
  apiKey: string | null,
): Record<string, string> {
  const headers: Record<string, string> = {
    "content-type": "application/json",
  };
  if (format === "anthropic") {
    headers["x-api-key"] = apiKey ?? "";
    headers["anthropic-version"] = "2023-06-01";
  } else if (apiKey !== null) {
    headers.authorization = `Bearer ${apiKey}`;
  }
  return headers;
}

function requireKey(profile: AiModelProfile, apiKey: string | null): void {
  if (apiKey === null && !isLocalEndpoint(profile.baseUrl)) {
    throw new Error("Add an API key for this model in Settings.");
  }
}

export async function testConnection(
  host: AddonMainHost,
  profile: AiModelProfile,
  apiKey: string | null,
): Promise<{ ok: boolean; error?: string }> {
  if (profile.model.trim().length === 0) {
    return { ok: false, error: "Enter a model ID." };
  }
  requireKey(profile, apiKey);
  const { url, format } = resolveEndpoint(profile);

  try {
    const response = await host.net.fetch(url, {
      method: "POST",
      headers: authHeaders(format, apiKey),
      body: JSON.stringify({
        model: profile.model,
        max_tokens: 8,
        messages: [{ role: "user", content: "Reply with ok." }],
      }),
    });
    if (!response.ok) {
      return {
        ok: false,
        error: parseErrorMessage(await response.text(), response.status),
      };
    }
    return { ok: true };
  } catch (error) {
    return {
      ok: false,
      error: error instanceof Error ? error.message : String(error),
    };
  }
}

export async function runChatTurn(
  host: AddonMainHost,
  profile: AiModelProfile,
  request: ChatTurnRequest,
  apiKey: string | null,
): Promise<ChatTurnResponse> {
  if (profile.model.trim().length === 0) {
    throw new Error("Add a model ID in Settings.");
  }
  requireKey(profile, apiKey);
  const { url, format } = resolveEndpoint(profile);
  const maxTokens = Math.min(
    DEFAULT_MAX_TOKENS,
    Math.max(64, request.maxTokens ?? DEFAULT_MAX_TOKENS),
  );
  const messages = normalizeMessages(request.contextHeader, request.messages);

  if (format === "anthropic") {
    const body: Record<string, unknown> = {
      model: profile.model,
      max_tokens: maxTokens,
      system: SYSTEM_PROMPT,
      messages: toAnthropicMessages(messages),
    };
    if (request.useTools && request.tools.length > 0) {
      body.tools = toAnthropicTools(request.tools);
    }

    const response = await host.net.fetch(url, {
      method: "POST",
      headers: authHeaders("anthropic", apiKey),
      body: JSON.stringify(body),
    });

    if (!response.ok) {
      const message = parseErrorMessage(await response.text(), response.status);
      if (response.status === 400 && request.useTools && /tool|schema/i.test(message)) {
        return { type: "tools_unsupported", error: message };
      }
      throw new Error(message);
    }

    const data = (await response.json()) as {
      content?: Array<{
        type: string;
        text?: string;
        id?: string;
        name?: string;
        input?: unknown;
      }>;
    };
    const blocks = data.content ?? [];
    const text = blocks
      .filter((block) => block.type === "text" && typeof block.text === "string")
      .map((block) => block.text!)
      .join("\n")
      .trim();
    const calls: AgentToolCall[] = blocks
      .filter((block) => block.type === "tool_use" && typeof block.name === "string")
      .map((block, index) => ({
        id: block.id ?? `call_${index}`,
        name: block.name!,
        argumentsJson: JSON.stringify(block.input ?? {}),
      }));

    if (calls.length > 0) return { type: "tool_calls", text, calls };
    return { type: "final", text: text || "(Empty response)" };
  }

  const body: Record<string, unknown> = {
    model: profile.model,
    max_tokens: maxTokens,
    messages: toOpenAiMessages(messages),
  };
  if (request.useTools && request.tools.length > 0) {
    body.tools = toOpenAiTools(request.tools);
    body.tool_choice = "auto";
  }

  const response = await host.net.fetch(url, {
    method: "POST",
    headers: authHeaders("openai", apiKey),
    body: JSON.stringify(body),
  });

  if (!response.ok) {
    const message = parseErrorMessage(await response.text(), response.status);
    if (
      response.status === 400 &&
      request.useTools &&
      /tool|function|choice|unsupported|schema/i.test(message)
    ) {
      return { type: "tools_unsupported", error: message };
    }
    throw new Error(message);
  }

  const data = (await response.json()) as {
    choices?: Array<{
      message?: {
        content?: string | null;
        tool_calls?: Array<{
          id?: string;
          function?: { name?: string; arguments?: string };
        }>;
      };
    }>;
  };
  const message = data.choices?.[0]?.message;
  const text = (message?.content ?? "").trim();
  const calls: AgentToolCall[] = (message?.tool_calls ?? [])
    .filter((call) => typeof call.function?.name === "string")
    .map((call, index) => ({
      id: call.id ?? `call_${index}`,
      name: call.function!.name!,
      argumentsJson: call.function?.arguments ?? "{}",
    }));

  if (calls.length > 0) return { type: "tool_calls", text, calls };
  return { type: "final", text: text || "(Empty response)" };
}
