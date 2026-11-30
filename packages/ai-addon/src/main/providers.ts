import type {
  AddonMainHost,
  AgentMessage,
  AgentToolCall,
  AgentToolDefinition,
  AiConfig,
  AiProvider,
  ChatTurnRequest,
  ChatTurnResponse,
} from "../shared/types";
import { getApiKey } from "./secrets";

const DEFAULT_OPENAI_ENDPOINT = "https://api.openai.com/v1/chat/completions";
const DEFAULT_OPENROUTER_ENDPOINT =
  "https://openrouter.ai/api/v1/chat/completions";
const DEFAULT_ANTHROPIC_ENDPOINT = "https://api.anthropic.com/v1/messages";

const SYSTEM_PROMPT = [
  "You are a concise SQL workbench assistant inside LogixZen.",
  "Always respect the active SQL dialect shown in Context.",
  "Call read-only context tools only for schema, SQL, errors, or notes you have not read yet.",
  "Never invent table names, column names, or error details. Give direct SQL fixes and clear explanations.",
].join(" ");

const MAX_TURNS = 12;
const MAX_MESSAGE_CHARS = 8192;
const DEFAULT_MAX_TOKENS = 1024;

export function defaultModelForProvider(provider: AiProvider): string {
  switch (provider) {
    case "openai":
      return "gpt-4o-mini";
    case "anthropic":
      return "claude-3-5-sonnet-latest";
    case "openrouter":
      return "openai/gpt-4o-mini";
    case "custom":
      return "";
  }
}

function validateEndpointUrl(rawUrl: string): URL {
  let parsed: URL;
  try {
    parsed = new URL(rawUrl.trim());
  } catch {
    throw new Error(`Invalid Base URL "${rawUrl}".`);
  }
  if (parsed.protocol === "https:") {
    return parsed;
  }
  const host = parsed.hostname.toLowerCase();
  if (
    parsed.protocol === "http:" &&
    (host === "localhost" || host === "127.0.0.1" || host === "[::1]")
  ) {
    return parsed;
  }
  throw new Error(
    "Base URL must use https:// (or http:// only for localhost / 127.0.0.1 / [::1]).",
  );
}

export function resolveEndpointUrl(
  provider: AiProvider,
  baseUrl: string | null,
): string {
  const custom = baseUrl?.trim() ?? "";
  if (provider === "anthropic") {
    if (custom.length === 0) return DEFAULT_ANTHROPIC_ENDPOINT;
    const parsed = validateEndpointUrl(custom);
    const cleaned = parsed.pathname.replace(/\/+$/, "");
    if (!cleaned.endsWith("/messages")) {
      parsed.pathname = `${cleaned}/messages`.replace(/^\/+/, "/");
    }
    return parsed.toString();
  }

  if (provider === "openrouter" && custom.length === 0) {
    return DEFAULT_OPENROUTER_ENDPOINT;
  }

  if (provider === "openai" && custom.length === 0) {
    return DEFAULT_OPENAI_ENDPOINT;
  }

  if (custom.length === 0) {
    throw new Error("Custom provider requires a Base URL.");
  }

  const parsed = validateEndpointUrl(custom);
  const pathTrimmed = parsed.pathname.replace(/\/+$/, "");
  if (
    pathTrimmed.endsWith("/chat/completions") ||
    pathTrimmed.endsWith("/responses")
  ) {
    return parsed.toString();
  }
  parsed.pathname = `${pathTrimmed}/chat/completions`.replace(/^\/+/, "/");
  return parsed.toString();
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
  const recent = messages.slice(-MAX_TURNS);
  return recent.map((msg, index) => {
    const content =
      index === 0 && msg.role === "user" && contextHeader.trim().length > 0
        ? `[Context: ${contextHeader.trim()}]\n${msg.content}`
        : msg.content;
    return {
      ...msg,
      content: trimContent(content),
    };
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
          function: {
            name: call.name,
            arguments: call.argumentsJson,
          },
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
        let parsedInput: unknown = {};
        try {
          parsedInput = JSON.parse(call.argumentsJson || "{}");
        } catch {}
        blocks.push({
          type: "tool_use",
          id: call.id,
          name: call.name,
          input: parsedInput,
        });
      }
      out.push({ role: "assistant", content: blocks });
    } else {
      out.push({ role: msg.role, content: msg.content });
    }
  }
  return out;
}

function isLocalhostEndpoint(urlString: string): boolean {
  try {
    const parsed = new URL(urlString);
    return (
      parsed.hostname === "localhost" ||
      parsed.hostname === "127.0.0.1" ||
      parsed.hostname === "[::1]"
    );
  } catch {
    return false;
  }
}

export async function runConnectionTest(
  host: AddonMainHost,
  config: Pick<AiConfig, "provider" | "model" | "baseUrl">,
  apiKeyOverride?: string,
  modelProfileId?: string,
  allowLegacyFallback = true,
): Promise<{ ok: boolean; error?: string }> {
  const endpoint = resolveEndpointUrl(config.provider, config.baseUrl);
  const model = config.model.trim() || defaultModelForProvider(config.provider);
  if (model.length === 0) {
    return { ok: false, error: "Specify a model identifier." };
  }
  const key =
    apiKeyOverride?.trim() ||
    (await getApiKey(host, modelProfileId, allowLegacyFallback));
  if (key === null && !isLocalhostEndpoint(endpoint)) {
    return { ok: false, error: "Configure an API key before testing." };
  }

  try {
    if (config.provider === "anthropic") {
      const response = await host.net.fetch(endpoint, {
        method: "POST",
        headers: {
          "content-type": "application/json",
          "x-api-key": key ?? "",
          "anthropic-version": "2023-06-01",
        },
        body: JSON.stringify({
          model,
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
    }

    const headers: Record<string, string> = {
      "content-type": "application/json",
    };
    if (key !== null) {
      headers.authorization = `Bearer ${key}`;
    }
    const response = await host.net.fetch(endpoint, {
      method: "POST",
      headers,
      body: JSON.stringify({
        model,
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

export async function executeChatStep(
  host: AddonMainHost,
  config: Pick<AiConfig, "provider" | "model" | "baseUrl">,
  request: ChatTurnRequest,
  modelProfileId?: string,
  allowLegacyFallback = true,
): Promise<ChatTurnResponse> {
  const endpoint = resolveEndpointUrl(config.provider, config.baseUrl);
  const model = config.model.trim() || defaultModelForProvider(config.provider);
  if (model.length === 0) {
    throw new Error("Configure a model name in Settings -> Assistant.");
  }

  const key = await getApiKey(host, modelProfileId, allowLegacyFallback);
  if (key === null && !isLocalhostEndpoint(endpoint)) {
    throw new Error("Configure your API key in Settings -> Assistant.");
  }

  const maxTokens = Math.min(
    DEFAULT_MAX_TOKENS,
    Math.max(64, request.maxTokens ?? DEFAULT_MAX_TOKENS),
  );
  const messages = normalizeMessages(request.contextHeader, request.messages);

  if (config.provider === "anthropic") {
    const body: Record<string, unknown> = {
      model,
      max_tokens: maxTokens,
      system: SYSTEM_PROMPT,
      messages: toAnthropicMessages(messages),
    };
    if (request.useTools && request.tools.length > 0) {
      body.tools = toAnthropicTools(request.tools);
    }

    const response = await host.net.fetch(endpoint, {
      method: "POST",
      headers: {
        "content-type": "application/json",
        "x-api-key": key ?? "",
        "anthropic-version": "2023-06-01",
      },
      body: JSON.stringify(body),
    });

    if (!response.ok) {
      const errText = await response.text();
      const message = parseErrorMessage(errText, response.status);
      if (
        response.status === 400 &&
        request.useTools &&
        /tool|schema/i.test(message)
      ) {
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
      .filter((b) => b.type === "text" && typeof b.text === "string")
      .map((b) => b.text!)
      .join("\n")
      .trim();
    const calls: AgentToolCall[] = blocks
      .filter((b) => b.type === "tool_use" && typeof b.name === "string")
      .map((b, idx) => ({
        id: b.id ?? `call_${idx}`,
        name: b.name!,
        argumentsJson: JSON.stringify(b.input ?? {}),
      }));

    if (calls.length > 0) {
      return { type: "tool_calls", text, calls };
    }
    return { type: "final", text: text || "(Empty response)" };
  }

  const headers: Record<string, string> = {
    "content-type": "application/json",
  };
  if (key !== null) {
    headers.authorization = `Bearer ${key}`;
  }
  const body: Record<string, unknown> = {
    model,
    max_tokens: maxTokens,
    messages: toOpenAiMessages(messages),
  };
  if (request.useTools && request.tools.length > 0) {
    body.tools = toOpenAiTools(request.tools);
    body.tool_choice = "auto";
  }

  const response = await host.net.fetch(endpoint, {
    method: "POST",
    headers,
    body: JSON.stringify(body),
  });

  if (!response.ok) {
    const errText = await response.text();
    const message = parseErrorMessage(errText, response.status);
    if (response.status === 400 && /max_completion_tokens/i.test(message)) {
      const retryBody = { ...body };
      delete retryBody.max_tokens;
      retryBody.max_completion_tokens = maxTokens;
      const retryRes = await host.net.fetch(endpoint, {
        method: "POST",
        headers,
        body: JSON.stringify(retryBody),
      });
      if (retryRes.ok) {
        const retryData = (await retryRes.json()) as {
          output_text?: string;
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
        const msg = retryData.choices?.[0]?.message;
        const text = (retryData.output_text ?? msg?.content ?? "").trim();
        const calls: AgentToolCall[] = (msg?.tool_calls ?? [])
          .filter((call) => typeof call.function?.name === "string")
          .map((call, idx) => ({
            id: call.id ?? `call_${idx}`,
            name: call.function!.name!,
            argumentsJson: call.function?.arguments ?? "{}",
          }));
        if (calls.length > 0) return { type: "tool_calls", text, calls };
        return { type: "final", text: text || "(Empty response)" };
      }
    }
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
    output_text?: string;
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

  if (typeof data.output_text === "string" && !data.choices?.length) {
    return { type: "final", text: data.output_text.trim() };
  }

  const msg = data.choices?.[0]?.message;
  const text = (msg?.content ?? "").trim();
  const rawCalls = msg?.tool_calls ?? [];
  const calls: AgentToolCall[] = rawCalls
    .filter((call) => typeof call.function?.name === "string")
    .map((call, idx) => ({
      id: call.id ?? `call_${idx}`,
      name: call.function!.name!,
      argumentsJson: call.function?.arguments ?? "{}",
    }));

  if (calls.length > 0) {
    return { type: "tool_calls", text, calls };
  }
  return { type: "final", text: text || "(Empty response)" };
}
