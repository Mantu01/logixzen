import {
  DEFAULT_SYSTEM_PROMPT,
  INTERNAL_SYSTEM_RULES,
  LEGACY_SYSTEM_PROMPT,
  PREVIOUS_DEFAULT_SYSTEM_PROMPT,
  isLocalEndpoint,
  type AddonMainHost,
  type AgentMessage,
  type AgentToolCall,
  type AgentToolDefinition,
  type AiModelProfile,
  type ChatTurnRequest,
  type ChatTurnResponse,
} from "../shared/types";

type WireFormat = "openai" | "anthropic";

const MAX_TURNS = 12;
const MAX_MESSAGE_CHARS = 8192;
const DEFAULT_MAX_TOKENS = 1024;

function parseBaseUrl(raw: string): URL {
  let parsed: URL;
  try {
    parsed = new URL(raw.trim());
  } catch {
    throw new Error(`Invalid Base URL "${raw}".`);
  }
  if (parsed.protocol === "https:") return parsed;
  if (parsed.protocol === "http:" && isLocalEndpoint(raw)) return parsed;
  throw new Error(
    "Base URL must use https:// or http:// on localhost only.",
  );
}

function wireFormatFor(baseUrl: string): WireFormat {
  try {
    const parsed = new URL(baseUrl.trim());
    const path = parsed.pathname.toLowerCase().replace(/\/+$/, "");
    if (
      parsed.hostname.toLowerCase().includes("anthropic.com") ||
      path.endsWith("/messages")
    ) {
      return "anthropic";
    }
  } catch {}
  return "openai";
}

export function resolveEndpoint(profile: AiModelProfile): {
  url: string;
  format: WireFormat;
} {
  const parsed = parseBaseUrl(profile.baseUrl);
  const trimmed = parsed.pathname.replace(/\/+$/, "");
  const format = wireFormatFor(profile.baseUrl);
  const suffix = format === "anthropic" ? "/messages" : "/chat/completions";
  parsed.pathname =
    trimmed.length === 0
      ? `/v1${suffix}`
      : trimmed.endsWith(suffix)
        ? trimmed
        : `${trimmed}${suffix}`;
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

function toOpenAiMessages(
  messages: AgentMessage[],
  systemPrompt: string,
): unknown[] {
  const out: unknown[] = [{ role: "system", content: systemPrompt }];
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
    throw new Error("Add an API key for this provider in Settings.");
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

async function postChatRequest(
  host: AddonMainHost,
  url: string,
  format: WireFormat,
  apiKey: string | null,
  body: Record<string, unknown>,
  useTools: boolean,
): Promise<{ ok: true; data: unknown } | { ok: false; fallback: ChatTurnResponse }> {
  const response = await host.net.fetch(url, {
    method: "POST",
    headers: authHeaders(format, apiKey),
    body: JSON.stringify(body),
  });
  if (response.ok) {
    return { ok: true, data: await response.json() };
  }
  const message = parseErrorMessage(await response.text(), response.status);
  if (
    response.status === 400 &&
    useTools &&
    /tool|function|choice|unsupported|schema/i.test(message)
  ) {
    return { ok: false, fallback: { type: "tools_unsupported", error: message } };
  }
  throw new Error(message);
}

function resolveSystemPrompt(userPrompt?: string): string {
  const trimmed = typeof userPrompt === "string" ? userPrompt.trim() : "";
  const isOutdatedDefault =
    trimmed.length === 0 ||
    trimmed === LEGACY_SYSTEM_PROMPT ||
    trimmed === PREVIOUS_DEFAULT_SYSTEM_PROMPT;
  const persona = isOutdatedDefault ? DEFAULT_SYSTEM_PROMPT : trimmed;
  return `${INTERNAL_SYSTEM_RULES}\n\nStyle:\n${persona}`;
}

export async function runChatTurn(
  host: AddonMainHost,
  profile: AiModelProfile,
  request: ChatTurnRequest,
  apiKey: string | null,
  systemPrompt?: string,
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
  const resolvedPrompt = resolveSystemPrompt(systemPrompt);
  const messages = normalizeMessages(request.contextHeader, request.messages);
  const includeTools = request.useTools && request.tools.length > 0;

  if (format === "anthropic") {
    const body: Record<string, unknown> = {
      model: profile.model,
      max_tokens: maxTokens,
      system: resolvedPrompt,
      messages: toAnthropicMessages(messages),
      ...(includeTools ? { tools: toAnthropicTools(request.tools) } : {}),
    };
    const res = await postChatRequest(host, url, format, apiKey, body, request.useTools);
    if (!res.ok) return res.fallback;

    const blocks = (
      (res.data as {
        content?: Array<{
          type: string;
          text?: string;
          id?: string;
          name?: string;
          input?: unknown;
        }>;
      }).content ?? []
    );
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
    return calls.length > 0
      ? { type: "tool_calls", text, calls }
      : { type: "final", text: text || "(Empty response)" };
  }

  const body: Record<string, unknown> = {
    model: profile.model,
    max_tokens: maxTokens,
    messages: toOpenAiMessages(messages, resolvedPrompt),
    ...(includeTools
      ? { tools: toOpenAiTools(request.tools), tool_choice: "auto" }
      : {}),
  };
  const res = await postChatRequest(host, url, format, apiKey, body, request.useTools);
  if (!res.ok) return res.fallback;

  const message = (
    res.data as {
      choices?: Array<{
        message?: {
          content?: string | null;
          tool_calls?: Array<{
            id?: string;
            function?: { name?: string; arguments?: string };
          }>;
        };
      }>;
    }
  ).choices?.[0]?.message;
  const text = (message?.content ?? "").trim();
  const calls: AgentToolCall[] = (message?.tool_calls ?? [])
    .filter((call) => typeof call.function?.name === "string")
    .map((call, index) => ({
      id: call.id ?? `call_${index}`,
      name: call.function!.name!,
      argumentsJson: call.function?.arguments ?? "{}",
    }));
  return calls.length > 0
    ? { type: "tool_calls", text, calls }
    : { type: "final", text: text || "(Empty response)" };
}
