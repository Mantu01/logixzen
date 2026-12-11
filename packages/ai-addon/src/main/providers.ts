import {
  DEEP_THINKING_RULES,
  DEFAULT_SYSTEM_PROMPT,
  INTERNAL_SYSTEM_RULES,
  LEGACY_SYSTEM_PROMPT,
  PREVIOUS_DEFAULT_SYSTEM_PROMPT,
  PREVIOUS_ROLE_SYSTEM_PROMPT,
  isLocalEndpoint,
  type AddonMainHost,
  type AgentMessage,
  type AgentToolCall,
  type AgentToolDefinition,
  type AiModelProfile,
  type ChatStreamEvent,
  type ChatTurnRequest,
  type ChatTurnResponse,
} from "../shared/types";

type WireFormat = "openai" | "anthropic" | "gemini";

const DEFAULT_ANTHROPIC_MAX_TOKENS = 16384;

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
    const host = parsed.hostname.toLowerCase();
    const path = parsed.pathname.toLowerCase().replace(/\/+$/, "");
    if (host.includes("anthropic.com") || path.endsWith("/messages")) {
      return "anthropic";
    }
    if (
      host.includes("generativelanguage.googleapis.com") &&
      !path.includes("/openai")
    ) {
      return "gemini";
    }
  } catch {}
  return "openai";
}

export function resolveEndpoint(
  profile: AiModelProfile,
  streaming = false,
): {
  url: string;
  format: WireFormat;
} {
  const parsed = parseBaseUrl(profile.baseUrl);
  const trimmed = parsed.pathname.replace(/\/+$/, "");
  const format = wireFormatFor(profile.baseUrl);
  if (format === "gemini") {
    const method = streaming ? "streamGenerateContent" : "generateContent";
    const base =
      trimmed.length === 0
        ? "/v1beta"
        : /:(generateContent|streamGenerateContent)$/i.test(trimmed)
          ? trimmed.replace(/:(generateContent|streamGenerateContent)$/i, "")
          : trimmed;
    if (base.includes("/models/")) {
      parsed.pathname = `${base}:${method}`;
    } else {
      parsed.pathname = `${base}/models/${encodeURIComponent(profile.model)}:${method}`;
    }
    parsed.search = streaming ? "?alt=sse" : "";
    parsed.hash = "";
    return { url: parsed.toString(), format };
  }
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

function normalizeMessages(
  contextHeader: string,
  messages: AgentMessage[],
): AgentMessage[] {
  return messages.map((msg, index) => {
    const content =
      index === 0 && msg.role === "user" && contextHeader.trim().length > 0
        ? `[Context: ${contextHeader.trim()}]\n${msg.content}`
        : msg.content;
    return { ...msg, content };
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
  return `HTTP ${status}: ${raw.slice(0, 400) || "Request failed"}`;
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

function toGeminiTools(tools: AgentToolDefinition[]): unknown[] {
  return [
    {
      functionDeclarations: tools.map((tool) => ({
        name: tool.name,
        description: tool.description,
        parameters: tool.parameters,
      })),
    },
  ];
}

function sanitizeJsonInput(raw: string): Record<string, unknown> {
  try {
    const parsed = JSON.parse(raw || "{}");
    if (parsed !== null && typeof parsed === "object" && !Array.isArray(parsed)) {
      return parsed as Record<string, unknown>;
    }
  } catch {}
  return {};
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
  const out: Array<{ role: "user" | "assistant"; content: unknown[] }> = [];

  const pushMessage = (role: "user" | "assistant", blocks: unknown[]) => {
    if (blocks.length === 0) return;
    const prev = out[out.length - 1];
    if (prev !== undefined && prev.role === role) {
      prev.content.push(...blocks);
    } else {
      out.push({ role, content: blocks });
    }
  };

  for (const msg of messages) {
    if (msg.role === "tool") {
      pushMessage("user", [
        {
          type: "tool_result",
          tool_use_id: msg.toolCallId ?? "tool_use",
          content: msg.content || "(empty)",
        },
      ]);
      continue;
    }

    if (msg.role === "assistant") {
      const blocks: unknown[] = [];
      if (msg.thinking && msg.thinkingSignature) {
        blocks.push({
          type: "thinking",
          thinking: msg.thinking,
          signature: msg.thinkingSignature,
        });
      }
      if (msg.content.length > 0) {
        blocks.push({ type: "text", text: msg.content });
      }
      if (msg.toolCalls && msg.toolCalls.length > 0) {
        for (const call of msg.toolCalls) {
          blocks.push({
            type: "tool_use",
            id: call.id,
            name: call.name,
            input: sanitizeJsonInput(call.argumentsJson),
          });
        }
      }
      if (blocks.length > 0) {
        pushMessage("assistant", blocks);
      }
      continue;
    }

    pushMessage("user", [{ type: "text", text: msg.content }]);
  }

  return out.map((entry) => {
    if (
      entry.content.length === 1 &&
      (entry.content[0] as { type?: string }).type === "text"
    ) {
      return {
        role: entry.role,
        content: (entry.content[0] as { text: string }).text,
      };
    }
    return entry;
  });
}

function toGeminiContents(messages: AgentMessage[]): unknown[] {
  const out: Array<{ role: "user" | "model"; parts: unknown[] }> = [];
  const callNames = new Map<string, string>();

  const pushPart = (role: "user" | "model", parts: unknown[]) => {
    if (parts.length === 0) return;
    const prev = out[out.length - 1];
    if (prev !== undefined && prev.role === role) {
      prev.parts.push(...parts);
    } else {
      out.push({ role, parts });
    }
  };

  for (const msg of messages) {
    if (msg.role === "tool") {
      const name = msg.toolName ?? callNames.get(msg.toolCallId ?? "") ?? "tool";
      let responseObj: unknown = { output: msg.content };
      try {
        const parsed = JSON.parse(msg.content);
        if (parsed !== null && typeof parsed === "object" && !Array.isArray(parsed)) {
          responseObj = parsed;
        }
      } catch {}
      pushPart("user", [
        {
          functionResponse: {
            name,
            response: responseObj,
          },
        },
      ]);
      continue;
    }

    if (msg.role === "assistant") {
      const parts: unknown[] = [];
      if (msg.content.length > 0) {
        parts.push({ text: msg.content });
      }
      for (const call of msg.toolCalls ?? []) {
        callNames.set(call.id, call.name);
        const part: Record<string, unknown> = {
          functionCall: {
            name: call.name,
            args: sanitizeJsonInput(call.argumentsJson),
          },
        };
        if (call.thoughtSignature) {
          part.thoughtSignature = call.thoughtSignature;
        }
        parts.push(part);
      }
      pushPart("model", parts);
      continue;
    }

    pushPart("user", [{ text: msg.content }]);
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
  } else if (format === "gemini") {
    if (apiKey !== null) {
      headers["x-goog-api-key"] = apiKey;
    }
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
  const { url, format } = resolveEndpoint(profile, false);

  const body =
    format === "gemini"
      ? {
          contents: [{ role: "user", parts: [{ text: "Reply with ok." }] }],
          generationConfig: { maxOutputTokens: 8 },
        }
      : {
          model: profile.model,
          max_tokens: 8,
          messages: [{ role: "user", content: "Reply with ok." }],
        };

  try {
    const response = await host.net.fetch(url, {
      method: "POST",
      headers: authHeaders(format, apiKey),
      body: JSON.stringify(body),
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

function resolveSystemPrompt(userPrompt?: string, deepThinking?: boolean): string {
  const trimmed = typeof userPrompt === "string" ? userPrompt.trim() : "";
  const isOutdatedDefault =
    trimmed.length === 0 ||
    trimmed === LEGACY_SYSTEM_PROMPT ||
    trimmed === PREVIOUS_DEFAULT_SYSTEM_PROMPT ||
    trimmed === PREVIOUS_ROLE_SYSTEM_PROMPT;
  const persona = isOutdatedDefault ? DEFAULT_SYSTEM_PROMPT : trimmed;
  const rules = deepThinking
    ? `${INTERNAL_SYSTEM_RULES}\n\n${DEEP_THINKING_RULES}`
    : INTERNAL_SYSTEM_RULES;
  return `${rules}\n\nAssistant Persona:\n${persona}`;
}

interface ThinkSplitter {
  push: (chunk: string) => { thinkingDelta: string; textDelta: string };
  flush: () => { thinkingDelta: string; textDelta: string };
}

function createThinkTagSplitter(): ThinkSplitter {
  let inThink = false;
  let pending = "";

  const drain = (final: boolean): { thinkingDelta: string; textDelta: string } => {
    let thinkingDelta = "";
    let textDelta = "";

    while (pending.length > 0) {
      const tag = inThink ? "</think>" : "<think>";
      const idx = pending.indexOf(tag);
      if (idx !== -1) {
        const piece = pending.slice(0, idx);
        if (inThink) thinkingDelta += piece;
        else textDelta += piece;
        pending = pending.slice(idx + tag.length);
        inThink = !inThink;
        continue;
      }

      if (!final) {
        const tailKeep = Math.min(tag.length - 1, pending.length);
        const safeCut = Math.max(0, pending.length - tailKeep);
        if (safeCut === 0) break;
        const piece = pending.slice(0, safeCut);
        if (inThink) thinkingDelta += piece;
        else textDelta += piece;
        pending = pending.slice(safeCut);
        break;
      }

      if (inThink) thinkingDelta += pending;
      else textDelta += pending;
      pending = "";
    }

    return { thinkingDelta, textDelta };
  };

  return {
    push: (chunk) => {
      pending += chunk;
      return drain(false);
    },
    flush: () => drain(true),
  };
}

async function consumeSseStream(
  response: Response,
  signal: AbortSignal | undefined,
  onData: (payload: string, eventName: string) => void,
): Promise<boolean> {
  if (!response.body || typeof response.body.getReader !== "function") {
    return false;
  }
  const reader = response.body.getReader();
  const decoder = new TextDecoder();
  let buffer = "";
  let eventName = "";
  let dataLines: string[] = [];

  const flushEvent = () => {
    if (dataLines.length === 0) {
      eventName = "";
      return;
    }
    const payload = dataLines.join("\n").trim();
    const currentEvent = eventName;
    eventName = "";
    dataLines = [];
    if (payload && payload !== "[DONE]") {
      onData(payload, currentEvent);
    }
  };

  try {
    while (true) {
      if (signal?.aborted) {
        await reader.cancel().catch(() => undefined);
        return true;
      }
      const { value, done } = await reader.read();
      if (done) break;
      buffer += decoder.decode(value, { stream: true });

      let nl = buffer.indexOf("\n");
      while (nl !== -1) {
        const line = buffer.slice(0, nl).replace(/\r$/, "");
        buffer = buffer.slice(nl + 1);
        if (line === "") {
          flushEvent();
        } else if (line.startsWith("event:")) {
          eventName = line.slice(6).trim();
        } else if (line.startsWith("data:")) {
          dataLines.push(line.slice(5).trimStart());
        }
        nl = buffer.indexOf("\n");
      }
    }
    if (buffer.trim().length > 0) {
      const line = buffer.replace(/\r$/, "");
      if (line.startsWith("data:")) {
        dataLines.push(line.slice(5).trimStart());
      }
      flushEvent();
    }
    return Boolean(signal?.aborted);
  } catch (error) {
    if (signal?.aborted || (error instanceof Error && error.name === "AbortError")) {
      return true;
    }
    throw error;
  }
}

export async function runChatTurn(
  host: AddonMainHost,
  profile: AiModelProfile,
  request: ChatTurnRequest,
  apiKey: string | null,
  systemPrompt?: string,
  options?: {
    signal?: AbortSignal;
    onStream?: (event: ChatStreamEvent) => void;
  },
): Promise<ChatTurnResponse> {
  if (profile.model.trim().length === 0) {
    throw new Error("Add a model ID in Settings.");
  }
  requireKey(profile, apiKey);

  const streamId = request.streamId ?? "";
  const emit = (event: ChatStreamEvent) => {
    if (!streamId) return;
    options?.onStream?.(event);
  };

  const resolvedPrompt = resolveSystemPrompt(systemPrompt, request.deepThinking);
  const messages = normalizeMessages(request.contextHeader, request.messages);
  const includeTools = request.useTools && request.tools.length > 0;
  const { url, format } = resolveEndpoint(profile, Boolean(streamId));

  const performFetch = async (
    targetUrl: string,
    bodyObj: Record<string, unknown>,
  ): Promise<{ ok: true; response: Response } | { ok: false; fallback: ChatTurnResponse }> => {
    try {
      const response = await host.net.fetch(targetUrl, {
        method: "POST",
        headers: authHeaders(format, apiKey),
        body: JSON.stringify(bodyObj),
        ...(options?.signal ? { signal: options.signal } : {}),
      });
      if (response.ok) {
        return { ok: true, response };
      }
      const message = parseErrorMessage(await response.text(), response.status);
      if (
        response.status === 400 &&
        request.useTools &&
        /tool|function|choice|unsupported|schema/i.test(message)
      ) {
        return { ok: false, fallback: { type: "tools_unsupported", error: message } };
      }
      throw new Error(message);
    } catch (error) {
      if (options?.signal?.aborted || (error instanceof Error && error.name === "AbortError")) {
        return {
          ok: false,
          fallback: { type: "aborted", text: "", calls: [] },
        };
      }
      throw error;
    }
  };

  if (format === "anthropic") {
    const requestedMaxTokens =
      request.maxTokens !== undefined && request.maxTokens > 0
        ? request.maxTokens
        : DEFAULT_ANTHROPIC_MAX_TOKENS;

    const sendAnthropic = (maxTokens: number, withThinking: boolean) =>
      performFetch(url, {
        model: profile.model,
        max_tokens: maxTokens,
        system: resolvedPrompt,
        messages: toAnthropicMessages(messages),
        ...(includeTools ? { tools: toAnthropicTools(request.tools) } : {}),
        ...(withThinking && maxTokens >= 2048
          ? {
              thinking: {
                type: "enabled",
                budget_tokens: Math.min(4096, Math.floor(maxTokens / 2)),
              },
            }
          : {}),
        ...(streamId ? { stream: true } : {}),
      });

    let res: Awaited<ReturnType<typeof performFetch>>;
    const useAnthropicThinking = request.deepThinking === true;
    try {
      res = await sendAnthropic(requestedMaxTokens, useAnthropicThinking);
    } catch (error) {
      const msg = error instanceof Error ? error.message : String(error);
      if (useAnthropicThinking && /thinking|budget/i.test(msg)) {
        res = await sendAnthropic(requestedMaxTokens, false);
      } else {
        const limitMatch = /max_tokens[^0-9]*\d+[^0-9]*(\d+)/i.exec(msg);
        const ceiling = limitMatch?.[1] ? Number(limitMatch[1]) : NaN;
        if (Number.isFinite(ceiling) && ceiling >= 256 && ceiling < requestedMaxTokens) {
          res = await sendAnthropic(ceiling, false);
        } else {
          throw error;
        }
      }
    }
    if (!res.ok) return res.fallback;

    const contentType = res.response.headers.get("content-type") ?? "";
    if (!streamId || contentType.includes("application/json")) {
      const data = (await res.response.json()) as {
        stop_reason?: string;
        content?: Array<{
          type: string;
          text?: string;
          thinking?: string;
          signature?: string;
          id?: string;
          name?: string;
          input?: unknown;
        }>;
      };
      const blocks = data.content ?? [];
      const thinking = blocks
        .filter((b) => b.type === "thinking" && typeof b.thinking === "string")
        .map((b) => b.thinking!)
        .join("\n");
      const thinkingSignature = blocks.find(
        (b) => b.type === "thinking" && typeof b.signature === "string",
      )?.signature;
      const text = blocks
        .filter((b) => b.type === "text" && typeof b.text === "string")
        .map((b) => b.text!)
        .join("\n");
      const calls: AgentToolCall[] = blocks
        .filter((b) => b.type === "tool_use" && typeof b.name === "string")
        .map((b, index) => ({
          id: b.id ?? `call_${Date.now().toString(36)}_${index}`,
          name: b.name!,
          argumentsJson: JSON.stringify(b.input ?? {}),
        }));
      const truncated = data.stop_reason === "max_tokens";
      if (thinking) emit({ streamId, type: "thinking_delta", delta: thinking });
      if (text) emit({ streamId, type: "text_delta", delta: text });
      return calls.length > 0
        ? {
            type: "tool_calls",
            text: text.trim(),
            calls,
            ...(thinking ? { thinking } : {}),
            ...(thinkingSignature ? { thinkingSignature } : {}),
            ...(truncated ? { truncated: true } : {}),
          }
        : {
            type: "final",
            text: text.trim() || "(Empty response)",
            ...(thinking ? { thinking } : {}),
            ...(thinkingSignature ? { thinkingSignature } : {}),
            ...(truncated ? { truncated: true } : {}),
          };
    }

    let text = "";
    let thinking = "";
    let thinkingSignature = "";
    let stopReason = "";
    const activeBlocks = new Map<
      number,
      { type: string; id?: string; name?: string; args?: string }
    >();
    const calls: AgentToolCall[] = [];

    const aborted = await consumeSseStream(res.response, options?.signal, (payload) => {
      let ev: Record<string, unknown>;
      try {
        ev = JSON.parse(payload) as Record<string, unknown>;
      } catch {
        return;
      }
      const evType = ev.type;
      if (evType === "content_block_start") {
        const index = Number(ev.index ?? 0);
        const block = (ev.content_block ?? {}) as Record<string, unknown>;
        const bType = String(block.type ?? "");
        if (bType === "tool_use") {
          const id = String(block.id ?? `call_${Date.now().toString(36)}_${index}`);
          const name = String(block.name ?? "");
          activeBlocks.set(index, { type: "tool_use", id, name, args: "" });
          emit({ streamId, type: "tool_call_delta", id, name });
        } else {
          activeBlocks.set(index, { type: bType });
        }
      } else if (evType === "content_block_delta") {
        const index = Number(ev.index ?? 0);
        const delta = (ev.delta ?? {}) as Record<string, unknown>;
        if (delta.type === "thinking_delta" && typeof delta.thinking === "string") {
          thinking += delta.thinking;
          emit({ streamId, type: "thinking_delta", delta: delta.thinking });
        } else if (delta.type === "signature_delta" && typeof delta.signature === "string") {
          thinkingSignature += delta.signature;
        } else if (delta.type === "text_delta" && typeof delta.text === "string") {
          text += delta.text;
          emit({ streamId, type: "text_delta", delta: delta.text });
        } else if (
          delta.type === "input_json_delta" &&
          typeof delta.partial_json === "string"
        ) {
          const entry = activeBlocks.get(index);
          if (entry && entry.type === "tool_use") {
            entry.args = `${entry.args ?? ""}${delta.partial_json}`;
            emit({
              streamId,
              type: "tool_call_delta",
              id: entry.id ?? `call_${index}`,
              argumentsDelta: delta.partial_json,
            });
          }
        }
      } else if (evType === "content_block_stop") {
        const index = Number(ev.index ?? 0);
        const entry = activeBlocks.get(index);
        if (entry?.type === "tool_use" && entry.name) {
          calls.push({
            id: entry.id ?? `call_${Date.now().toString(36)}_${index}`,
            name: entry.name,
            argumentsJson: entry.args?.trim() || "{}",
          });
        }
        activeBlocks.delete(index);
      } else if (evType === "message_delta") {
        const delta = (ev.delta ?? {}) as { stop_reason?: string };
        if (typeof delta.stop_reason === "string") {
          stopReason = delta.stop_reason;
        }
      } else if (evType === "error") {
        const err = (ev.error as { message?: string } | undefined)?.message;
        if (err) throw new Error(err);
      }
    });

    if (aborted) {
      return {
        type: "aborted",
        text,
        calls,
        ...(thinking ? { thinking } : {}),
        ...(thinkingSignature ? { thinkingSignature } : {}),
      };
    }
    const truncated = stopReason === "max_tokens";
    return calls.length > 0
      ? {
          type: "tool_calls",
          text: text.trim(),
          calls,
          ...(thinking ? { thinking } : {}),
          ...(thinkingSignature ? { thinkingSignature } : {}),
          ...(truncated ? { truncated: true } : {}),
        }
      : {
          type: "final",
          text: text.trim() || "(Empty response)",
          ...(thinking ? { thinking } : {}),
          ...(thinkingSignature ? { thinkingSignature } : {}),
          ...(truncated ? { truncated: true } : {}),
        };
  }

  if (format === "gemini") {
    const geminiBody: Record<string, unknown> = {
      systemInstruction: { parts: [{ text: resolvedPrompt }] },
      contents: toGeminiContents(messages),
      generationConfig: {
        ...(request.maxTokens !== undefined && request.maxTokens > 0
          ? { maxOutputTokens: request.maxTokens }
          : {}),
        ...(request.deepThinking
          ? { thinkingConfig: { includeThoughts: true, thinkingBudget: 8192 } }
          : {}),
      },
      ...(includeTools ? { tools: toGeminiTools(request.tools) } : {}),
    };

    let res: Awaited<ReturnType<typeof performFetch>>;
    try {
      res = await performFetch(url, geminiBody);
    } catch (error) {
      const msg = error instanceof Error ? error.message : String(error);
      if (/thinking/i.test(msg)) {
        const retryConfig = { ...(geminiBody.generationConfig as Record<string, unknown>) };
        delete retryConfig.thinkingConfig;
        geminiBody.generationConfig = retryConfig;
        res = await performFetch(url, geminiBody);
      } else {
        throw error;
      }
    }
    if (!res.ok) return res.fallback;

    let text = "";
    let thinking = "";
    let finishReason = "";
    const calls: AgentToolCall[] = [];
    let callCounter = 0;

    const processParts = (
      parts: Array<{
        text?: string;
        thought?: boolean;
        thoughtSignature?: string;
        functionCall?: { name?: string; args?: unknown };
      }>,
    ) => {
      for (const part of parts) {
        if (typeof part.text === "string" && part.text.length > 0) {
          if (part.thought) {
            thinking += part.text;
            emit({ streamId, type: "thinking_delta", delta: part.text });
          } else {
            text += part.text;
            emit({ streamId, type: "text_delta", delta: part.text });
          }
        }
        if (part.functionCall?.name) {
          callCounter += 1;
          const id = `gemini_call_${Date.now().toString(36)}_${callCounter}`;
          calls.push({
            id,
            name: part.functionCall.name,
            argumentsJson: JSON.stringify(part.functionCall.args ?? {}),
            ...(part.thoughtSignature ? { thoughtSignature: part.thoughtSignature } : {}),
          });
          emit({ streamId, type: "tool_call_delta", id, name: part.functionCall.name });
        }
      }
    };

    const contentType = res.response.headers.get("content-type") ?? "";
    if (!streamId || contentType.includes("application/json")) {
      const data = (await res.response.json()) as {
        candidates?: Array<{ finishReason?: string; content?: { parts?: unknown[] } }>;
      };
      for (const cand of data.candidates ?? []) {
        if (typeof cand.finishReason === "string") {
          finishReason = cand.finishReason;
        }
        processParts(
          (cand.content?.parts ?? []) as Parameters<typeof processParts>[0],
        );
      }
      const truncated = finishReason === "MAX_TOKENS";
      return calls.length > 0
        ? {
            type: "tool_calls",
            text: text.trim(),
            calls,
            ...(thinking ? { thinking } : {}),
            ...(truncated ? { truncated: true } : {}),
          }
        : {
            type: "final",
            text: text.trim() || "(Empty response)",
            ...(thinking ? { thinking } : {}),
            ...(truncated ? { truncated: true } : {}),
          };
    }

    const aborted = await consumeSseStream(res.response, options?.signal, (payload) => {
      let chunk: {
        candidates?: Array<{ finishReason?: string; content?: { parts?: unknown[] } }>;
      };
      try {
        chunk = JSON.parse(payload) as typeof chunk;
      } catch {
        return;
      }
      for (const cand of chunk.candidates ?? []) {
        if (typeof cand.finishReason === "string") {
          finishReason = cand.finishReason;
        }
        processParts(
          (cand.content?.parts ?? []) as Parameters<typeof processParts>[0],
        );
      }
    });

    if (aborted) {
      return { type: "aborted", text, calls, ...(thinking ? { thinking } : {}) };
    }
    const truncated = finishReason === "MAX_TOKENS";
    return calls.length > 0
      ? {
          type: "tool_calls",
          text: text.trim(),
          calls,
          ...(thinking ? { thinking } : {}),
          ...(truncated ? { truncated: true } : {}),
        }
      : {
          type: "final",
          text: text.trim() || "(Empty response)",
          ...(thinking ? { thinking } : {}),
          ...(truncated ? { truncated: true } : {}),
        };
  }

  const openAiBody: Record<string, unknown> = {
    model: profile.model,
    ...(request.maxTokens !== undefined && request.maxTokens > 0
      ? { max_tokens: request.maxTokens }
      : {}),
    messages: toOpenAiMessages(messages, resolvedPrompt),
    ...(request.deepThinking ? { reasoning_effort: "high" } : {}),
    ...(includeTools
      ? { tools: toOpenAiTools(request.tools), tool_choice: "auto" }
      : {}),
    ...(streamId ? { stream: true } : {}),
  };

  let res: Awaited<ReturnType<typeof performFetch>>;
  try {
    res = await performFetch(url, openAiBody);
  } catch (error) {
    const msg = error instanceof Error ? error.message : String(error);
    if (request.deepThinking && /reasoning|unsupported|unknown/i.test(msg)) {
      delete openAiBody.reasoning_effort;
      res = await performFetch(url, openAiBody);
    } else {
      throw error;
    }
  }
  if (!res.ok) return res.fallback;

  const contentType = res.response.headers.get("content-type") ?? "";
  if (!streamId || contentType.includes("application/json")) {
    const data = (await res.response.json()) as {
      choices?: Array<{
        finish_reason?: string | null;
        message?: {
          content?: string | null;
          reasoning_content?: string | null;
          reasoning?: string | null;
          tool_calls?: Array<{
            id?: string;
            function?: { name?: string; arguments?: string };
          }>;
        };
      }>;
    };
    const choice = data.choices?.[0];
    const message = choice?.message;
    const rawContent = message?.content ?? "";
    let thinking = (message?.reasoning_content ?? message?.reasoning ?? "").trim();
    const splitter = createThinkTagSplitter();
    const split = splitter.push(rawContent);
    const tail = splitter.flush();
    const text = `${split.textDelta}${tail.textDelta}`;
    const inlineThinking = `${split.thinkingDelta}${tail.thinkingDelta}`;
    if (inlineThinking) {
      thinking = thinking ? `${thinking}\n${inlineThinking}` : inlineThinking;
    }
    const calls: AgentToolCall[] = (message?.tool_calls ?? [])
      .filter((call) => typeof call.function?.name === "string")
      .map((call, index) => ({
        id: call.id ?? `call_${Date.now().toString(36)}_${index}`,
        name: call.function!.name!,
        argumentsJson: call.function?.arguments ?? "{}",
      }));
    const truncated = choice?.finish_reason === "length";
    if (thinking) emit({ streamId, type: "thinking_delta", delta: thinking });
    if (text) emit({ streamId, type: "text_delta", delta: text });
    return calls.length > 0
      ? {
          type: "tool_calls",
          text: text.trim(),
          calls,
          ...(thinking ? { thinking } : {}),
          ...(truncated ? { truncated: true } : {}),
        }
      : {
          type: "final",
          text: text.trim() || "(Empty response)",
          ...(thinking ? { thinking } : {}),
          ...(truncated ? { truncated: true } : {}),
        };
  }

  let text = "";
  let thinking = "";
  let finishReason = "";
  const splitter = createThinkTagSplitter();
  const toolAcc = new Map<number, { id: string; name: string; args: string }>();

  const emitSplit = (part: { thinkingDelta: string; textDelta: string }) => {
    if (part.thinkingDelta) {
      thinking += part.thinkingDelta;
      emit({ streamId, type: "thinking_delta", delta: part.thinkingDelta });
    }
    if (part.textDelta) {
      text += part.textDelta;
      emit({ streamId, type: "text_delta", delta: part.textDelta });
    }
  };

  const aborted = await consumeSseStream(res.response, options?.signal, (payload) => {
    let chunk: {
      error?: { message?: string };
      choices?: Array<{
        finish_reason?: string | null;
        delta?: {
          content?: string | null;
          reasoning_content?: string | null;
          reasoning?: string | null;
          thinking?: string | null;
          tool_calls?: Array<{
            index?: number;
            id?: string;
            function?: { name?: string; arguments?: string };
          }>;
        };
      }>;
    };
    try {
      chunk = JSON.parse(payload) as typeof chunk;
    } catch {
      return;
    }
    if (chunk.error?.message) {
      throw new Error(chunk.error.message);
    }
    const choice = chunk.choices?.[0];
    if (typeof choice?.finish_reason === "string") {
      finishReason = choice.finish_reason;
    }
    const delta = choice?.delta;
    if (!delta) return;

    const reasonChunk =
      delta.reasoning_content ?? delta.reasoning ?? delta.thinking ?? "";
    if (typeof reasonChunk === "string" && reasonChunk.length > 0) {
      thinking += reasonChunk;
      emit({ streamId, type: "thinking_delta", delta: reasonChunk });
    }

    if (typeof delta.content === "string" && delta.content.length > 0) {
      emitSplit(splitter.push(delta.content));
    }

    for (const tc of delta.tool_calls ?? []) {
      const idx = tc.index ?? 0;
      const existing = toolAcc.get(idx) ?? {
        id: tc.id ?? `call_${Date.now().toString(36)}_${idx}`,
        name: "",
        args: "",
      };
      if (tc.id) existing.id = tc.id;
      if (tc.function?.name) existing.name += tc.function.name;
      if (tc.function?.arguments) existing.args += tc.function.arguments;
      toolAcc.set(idx, existing);
      emit({
        streamId,
        type: "tool_call_delta",
        id: existing.id,
        name: tc.function?.name,
        argumentsDelta: tc.function?.arguments,
      });
    }
  });

  emitSplit(splitter.flush());

  const calls: AgentToolCall[] = Array.from(toolAcc.entries())
    .sort((a, b) => a[0] - b[0])
    .map(([, entry]) => entry)
    .filter((entry) => entry.name.trim().length > 0)
    .map((entry) => ({
      id: entry.id,
      name: entry.name,
      argumentsJson: entry.args.trim() || "{}",
    }));

  if (aborted) {
    return {
      type: "aborted",
      text,
      calls,
      ...(thinking ? { thinking } : {}),
    };
  }
  const truncated = finishReason === "length";
  return calls.length > 0
    ? {
        type: "tool_calls",
        text: text.trim(),
        calls,
        ...(thinking ? { thinking } : {}),
        ...(truncated ? { truncated: true } : {}),
      }
    : {
        type: "final",
        text: text.trim() || "(Empty response)",
        ...(thinking ? { thinking } : {}),
        ...(truncated ? { truncated: true } : {}),
      };
}
