import { getPreset, supportsProtocol, type RouterProtocol } from "./presets";
import type { AuthStyle, ProviderRow, RouteTargetRow, Usage } from "./types";
import { decryptSecret } from "./security";

const encoder = new TextEncoder();

export type UpstreamProtocolMode = "native" | "anthropic-messages-to-chat";

export class ProtocolAdapterError extends Error {
  constructor(
    message: string,
    readonly code: string,
  ) {
    super(message);
    this.name = "ProtocolAdapterError";
  }
}

export function upstreamProtocolMode(
  presetId: string,
  protocol: RouterProtocol,
  upstreamPath: string,
): UpstreamProtocolMode | null {
  if (supportsProtocol(presetId, protocol)) return "native";
  if (protocol === "messages" && upstreamPath === "messages" && supportsProtocol(presetId, "chat")) {
    return "anthropic-messages-to-chat";
  }
  return null;
}

function objectValue(value: unknown): Record<string, unknown> | null {
  return value && typeof value === "object" && !Array.isArray(value) ? value as Record<string, unknown> : null;
}

function adapterError(message: string, code = "protocol_adapter_invalid_request"): never {
  throw new ProtocolAdapterError(message, code);
}

function requiredAdapterString(value: unknown, field: string): string {
  if (typeof value !== "string" || !value.trim()) adapterError(`${field} must be a non-empty string.`);
  return value;
}

function anthropicText(value: unknown, field: string): string {
  if (typeof value === "string") return value;
  if (!Array.isArray(value)) adapterError(`${field} must be text or an array of text blocks.`);
  return value
    .map((item, index) => {
      const block = objectValue(item);
      if (!block || block.type !== "text" || typeof block.text !== "string") {
        adapterError(`${field}[${index}] cannot be represented by the OpenAI Chat adapter.`);
      }
      return block.text;
    })
    .join("\n");
}

type OpenAIContentPart =
  | { type: "text"; text: string }
  | { type: "image_url"; image_url: { url: string } };

function openAIContent(parts: OpenAIContentPart[]): string | OpenAIContentPart[] {
  if (parts.every((part) => part.type === "text")) return parts.map((part) => part.text).join("\n");
  return parts;
}

function anthropicImage(block: Record<string, unknown>, field: string): OpenAIContentPart {
  const source = objectValue(block.source);
  if (!source) adapterError(`${field}.source must be an image source.`);
  if (source.type === "base64") {
    const mediaType = requiredAdapterString(source.media_type, `${field}.source.media_type`);
    const data = requiredAdapterString(source.data, `${field}.source.data`);
    return { type: "image_url", image_url: { url: `data:${mediaType};base64,${data}` } };
  }
  if (source.type === "url") {
    return { type: "image_url", image_url: { url: requiredAdapterString(source.url, `${field}.source.url`) } };
  }
  return adapterError(`${field}.source.type is not supported by the OpenAI Chat adapter.`);
}

function adaptAnthropicUserMessage(content: unknown, field: string): Array<Record<string, unknown>> {
  if (typeof content === "string") return [{ role: "user", content }];
  if (!Array.isArray(content)) adapterError(`${field} must be text or an array of content blocks.`);

  const parts: OpenAIContentPart[] = [];
  const toolResults: Array<Record<string, unknown>> = [];
  content.forEach((item, index) => {
    const block = objectValue(item);
    const blockField = `${field}[${index}]`;
    if (!block || typeof block.type !== "string") adapterError(`${blockField} must be a typed content block.`);
    if (block.type === "text") {
      if (typeof block.text !== "string") adapterError(`${blockField}.text must be a string.`);
      parts.push({ type: "text", text: block.text });
      return;
    }
    if (block.type === "image") {
      parts.push(anthropicImage(block, blockField));
      return;
    }
    if (block.type === "tool_result") {
      toolResults.push({
        role: "tool",
        tool_call_id: requiredAdapterString(block.tool_use_id, `${blockField}.tool_use_id`),
        content: anthropicText(block.content ?? "", `${blockField}.content`),
      });
      return;
    }
    adapterError(`${blockField} type '${block.type}' is not supported by the OpenAI Chat adapter.`);
  });

  // Chat Completions requires tool results immediately after the assistant tool call.
  if (parts.length) toolResults.push({ role: "user", content: openAIContent(parts) });
  return toolResults;
}

function adaptAnthropicAssistantMessage(content: unknown, field: string): Record<string, unknown> {
  if (typeof content === "string") return { role: "assistant", content };
  if (!Array.isArray(content)) adapterError(`${field} must be text or an array of content blocks.`);

  const text: string[] = [];
  const toolCalls: Array<Record<string, unknown>> = [];
  content.forEach((item, index) => {
    const block = objectValue(item);
    const blockField = `${field}[${index}]`;
    if (!block || typeof block.type !== "string") adapterError(`${blockField} must be a typed content block.`);
    if (block.type === "text") {
      if (typeof block.text !== "string") adapterError(`${blockField}.text must be a string.`);
      text.push(block.text);
      return;
    }
    if (block.type === "tool_use") {
      const input = objectValue(block.input);
      if (!input) adapterError(`${blockField}.input must be an object.`);
      toolCalls.push({
        id: requiredAdapterString(block.id, `${blockField}.id`),
        type: "function",
        function: {
          name: requiredAdapterString(block.name, `${blockField}.name`),
          arguments: JSON.stringify(input),
        },
      });
      return;
    }
    adapterError(`${blockField} type '${block.type}' is not supported by the OpenAI Chat adapter.`);
  });
  return {
    role: "assistant",
    content: text.length ? text.join("\n") : null,
    ...(toolCalls.length ? { tool_calls: toolCalls } : {}),
  };
}

function adaptAnthropicTools(value: unknown): Array<Record<string, unknown>> {
  if (!Array.isArray(value)) adapterError("tools must be an array.");
  return value.map((item, index) => {
    const tool = objectValue(item);
    if (!tool) adapterError(`tools[${index}] must be an object.`);
    const inputSchema = objectValue(tool.input_schema);
    if (!inputSchema) adapterError(`tools[${index}].input_schema must be an object.`);
    return {
      type: "function",
      function: {
        name: requiredAdapterString(tool.name, `tools[${index}].name`),
        ...(typeof tool.description === "string" ? { description: tool.description } : {}),
        parameters: inputSchema,
        ...(typeof tool.strict === "boolean" ? { strict: tool.strict } : {}),
      },
    };
  });
}

function adaptAnthropicToolChoice(value: unknown): { toolChoice: unknown; parallelToolCalls?: boolean } {
  const choice = objectValue(value);
  if (!choice || typeof choice.type !== "string") adapterError("tool_choice must be a typed object.");
  const parallelToolCalls = typeof choice.disable_parallel_tool_use === "boolean"
    ? !choice.disable_parallel_tool_use
    : undefined;
  if (choice.type === "auto") return { toolChoice: "auto", parallelToolCalls };
  if (choice.type === "any") return { toolChoice: "required", parallelToolCalls };
  if (choice.type === "none") return { toolChoice: "none", parallelToolCalls };
  if (choice.type === "tool") {
    return {
      toolChoice: { type: "function", function: { name: requiredAdapterString(choice.name, "tool_choice.name") } },
      parallelToolCalls,
    };
  }
  return adapterError(`tool_choice type '${choice.type}' is not supported by the OpenAI Chat adapter.`);
}

function _buildAdaptedChatBody(body: Record<string, unknown>, streaming: boolean): Record<string, unknown> {
  if (body.top_k !== undefined) adapterError("top_k is not supported by the OpenAI Chat adapter.");
  const thinking = objectValue(body.thinking);
  if (body.thinking !== undefined && thinking?.type !== "disabled") {
    adapterError("Anthropic extended thinking is not supported by the OpenAI Chat adapter.");
  }

  if (!Array.isArray(body.messages)) adapterError("messages must be an array.");
  const messages: Array<Record<string, unknown>> = [];
  if (body.system !== undefined) {
    messages.push({ role: "system", content: anthropicText(body.system, "system") });
  }
  body.messages.forEach((item, index) => {
    const message = objectValue(item);
    if (!message) adapterError(`messages[${index}] must be an object.`);
    if (message.role === "user") {
      messages.push(...adaptAnthropicUserMessage(message.content, `messages[${index}].content`));
      return;
    }
    if (message.role === "assistant") {
      messages.push(adaptAnthropicAssistantMessage(message.content, `messages[${index}].content`));
      return;
    }
    adapterError(`messages[${index}].role must be 'user' or 'assistant'.`);
  });

  const maxTokens = Number(body.max_tokens);
  if (!Number.isInteger(maxTokens) || maxTokens <= 0) adapterError("max_tokens must be a positive integer.");
  const output: Record<string, unknown> = {
    model: requiredAdapterString(body.model, "model"),
    messages,
    max_tokens: maxTokens,
    stream: streaming,
  };
  for (const name of ["temperature", "top_p"] as const) {
    if (body[name] !== undefined) {
      if (typeof body[name] !== "number" || !Number.isFinite(body[name])) adapterError(`${name} must be a finite number.`);
      output[name] = body[name];
    }
  }
  if (body.stop_sequences !== undefined) {
    if (!Array.isArray(body.stop_sequences) || !body.stop_sequences.every((item) => typeof item === "string")) {
      adapterError("stop_sequences must be an array of strings.");
    }
    output.stop = body.stop_sequences;
  }
  if (body.tools !== undefined) output.tools = adaptAnthropicTools(body.tools);
  if (body.tool_choice !== undefined) {
    const choice = adaptAnthropicToolChoice(body.tool_choice);
    output.tool_choice = choice.toolChoice;
    if (choice.parallelToolCalls !== undefined) output.parallel_tool_calls = choice.parallelToolCalls;
  }
  const metadata = objectValue(body.metadata);
  if (typeof metadata?.user_id === "string" && metadata.user_id) output.user = metadata.user_id;
  return output;
}

export function adaptAnthropicMessagesRequest(body: Record<string, unknown>): Record<string, unknown> {
  if (body.stream === true) {
    adapterError(
      "Streaming Anthropic Messages cannot be translated to OpenAI Chat Completions safely.",
      "protocol_adapter_streaming_not_supported",
    );
  }
  return _buildAdaptedChatBody(body, false);
}

export function adaptAnthropicMessagesRequestStream(body: Record<string, unknown>): Record<string, unknown> {
  return _buildAdaptedChatBody(body, true);
}

function openAIResponseText(value: unknown): Array<{ type: "text"; text: string }> {
  if (value === null || value === undefined) return [];
  if (typeof value === "string") {
    if (!value) return [];
    return [{ type: "text", text: value }];
  }
  if (!Array.isArray(value)) return [];
  return value.flatMap((item) => {
    const block = objectValue(item);
    if (!block) return [];
    const text = typeof block.text === "string" ? block.text : typeof block.content === "string" ? block.content : null;
    if (text === null || text === "") return [];
    return [{ type: "text" as const, text }];
  });
}

function openAIToolInput(value: unknown, field: string): Record<string, unknown> {
  if (objectValue(value)) return objectValue(value)!;
  if (typeof value !== "string") adapterError(`${field} must be a JSON object.`, "protocol_adapter_invalid_response");
  try {
    const parsed = JSON.parse(value);
    const input = objectValue(parsed);
    if (!input) adapterError(`${field} must contain a JSON object.`, "protocol_adapter_invalid_response");
    return input;
  } catch (error) {
    if (error instanceof ProtocolAdapterError) throw error;
    return adapterError(`${field} contained invalid JSON.`, "protocol_adapter_invalid_response");
  }
}

export function adaptOpenAIChatResponse(
  value: unknown,
  requestedModel: string,
): Record<string, unknown> {
  const root = objectValue(value);
  const choices = root && Array.isArray(root.choices) ? root.choices : [];
  const choice = objectValue(choices[0]);
  const message = objectValue(choice?.message);
  if (!root || !choice || !message) {
    adapterError("OpenAI-compatible provider returned no assistant choice.", "protocol_adapter_invalid_response");
  }

  const content: Array<Record<string, unknown>> = [...openAIResponseText(message.content)];
  if (!content.length && typeof message.refusal === "string" && message.refusal) {
    content.push({ type: "text", text: message.refusal });
  }
  if (Array.isArray(message.tool_calls)) {
    message.tool_calls.forEach((item, index) => {
      const toolCall = objectValue(item);
      const fn = objectValue(toolCall?.function);
      if (!toolCall || !fn) {
        adapterError(`choices[0].message.tool_calls[${index}] is invalid.`, "protocol_adapter_invalid_response");
      }
      content.push({
        type: "tool_use",
        id: requiredAdapterString(toolCall.id, `choices[0].message.tool_calls[${index}].id`),
        name: requiredAdapterString(fn.name, `choices[0].message.tool_calls[${index}].function.name`),
        input: openAIToolInput(fn.arguments, `choices[0].message.tool_calls[${index}].function.arguments`),
      });
    });
  }
  // NVIDIA NIM may return message.content = null or empty; preserve the assistant
  // turn as empty text so the client sees a valid Anthropic message instead of a 502.
  if (!content.length) {
    content.push({ type: "text", text: "" });
  }

  const usage = objectValue(root.usage);
  const inputTokens = Number(usage?.prompt_tokens ?? 0);
  const outputTokens = Number(usage?.completion_tokens ?? 0);
  const finishReason = choice.finish_reason;
  const stopReason = finishReason === "length"
    ? "max_tokens"
    : finishReason === "tool_calls"
      ? "tool_use"
      : finishReason === "content_filter"
        ? "refusal"
        : "end_turn";
  const sourceId = typeof root.id === "string" && root.id ? root.id : crypto.randomUUID().replace(/-/g, "");
  return {
    id: sourceId.startsWith("msg_") ? sourceId : `msg_${sourceId}`,
    type: "message",
    role: "assistant",
    content,
    model: requestedModel,
    stop_reason: stopReason,
    stop_sequence: null,
    usage: {
      input_tokens: Number.isFinite(inputTokens) ? inputTokens : 0,
      output_tokens: Number.isFinite(outputTokens) ? outputTokens : 0,
    },
  };
}

function sseEvent(event: string, data: Record<string, unknown>): string {
  return `event: ${event}\ndata: ${JSON.stringify(data)}\n\n`;
}

export function createAnthropicStreamTransformer(requestedModel: string): TransformStream<Uint8Array, Uint8Array> {
  const decoder = new TextDecoder();
  const encoder = new TextEncoder();
  let buffer = "";
  let started = false;
  let finished = false;
  let outputTokens = 0;
  const messageId = `msg_${crypto.randomUUID().replace(/-/g, "")}`;

  return new TransformStream<Uint8Array, Uint8Array>({
    transform(chunk, controller) {
      buffer += decoder.decode(chunk, { stream: true });
      const lines = buffer.split(/\r?\n/);
      buffer = lines.pop() ?? "";
      for (const line of lines) {
        if (finished) continue;
        if (!line.startsWith("data:")) continue;
        const payload = line.slice(5).trim();
        if (!payload || payload === "[DONE]") {
          finished = true;
          if (started) {
            controller.enqueue(
              encoder.encode(
                sseEvent("message_delta", {
                  type: "message_delta",
                  delta: { stop_reason: "end_turn" },
                  usage: { output_tokens: outputTokens },
                }),
              ),
            );
            controller.enqueue(encoder.encode(sseEvent("message_stop", { type: "message_stop" })));
          }
          continue;
        }
        let parsed: unknown;
        try {
          parsed = JSON.parse(payload);
        } catch {
          continue;
        }
        const root = objectValue(parsed);
        if (!root) continue;
        const choices = Array.isArray(root.choices) ? root.choices : [];
        const choice = objectValue(choices[0]);
        if (!choice) continue;
        const delta = objectValue(choice.delta);
        if (!delta) continue;

        if (!started) {
          started = true;
          const usage = objectValue(root.usage);
          const inputTokens = Number(usage?.prompt_tokens ?? 0);
          controller.enqueue(
            encoder.encode(
              sseEvent("message_start", {
                type: "message_start",
                message: {
                  id: messageId,
                  type: "message",
                  role: "assistant",
                  model: requestedModel,
                  content: [],
                  stop_reason: null,
                  stop_sequence: null,
                  usage: {
                    input_tokens: Number.isFinite(inputTokens) ? inputTokens : 0,
                    output_tokens: 0,
                  },
                },
              }),
            ),
          );
          controller.enqueue(
            encoder.encode(
              sseEvent("content_block_start", {
                type: "content_block_start",
                index: 0,
                content_block: { type: "text", text: "" },
              }),
            ),
          );
        }

        const text = typeof delta.content === "string" ? delta.content : "";
        if (text) {
          outputTokens += 1; // best-effort token count
          controller.enqueue(
            encoder.encode(
              sseEvent("content_block_delta", {
                type: "content_block_delta",
                index: 0,
                delta: { type: "text_delta", text },
              }),
            ),
          );
        }

        const finishReason = choice.finish_reason;
        if (finishReason && finishReason !== "null" && finishReason !== null) {
          finished = true;
          const stopReason =
            finishReason === "length"
              ? "max_tokens"
              : finishReason === "tool_calls"
                ? "tool_use"
                : finishReason === "content_filter"
                  ? "refusal"
                  : "end_turn";
          controller.enqueue(
            encoder.encode(
              sseEvent("message_delta", {
                type: "message_delta",
                delta: { stop_reason: stopReason },
                usage: { output_tokens: outputTokens },
              }),
            ),
          );
          controller.enqueue(encoder.encode(sseEvent("message_stop", { type: "message_stop" })));
        }
      }
    },
    flush(controller) {
      if (!started) {
        controller.enqueue(
          encoder.encode(
            sseEvent("message_start", {
              type: "message_start",
              message: {
                id: messageId,
                type: "message",
                role: "assistant",
                model: requestedModel,
                content: [],
                stop_reason: null,
                stop_sequence: null,
                usage: { input_tokens: 0, output_tokens: 0 },
              },
            }),
          ),
        );
        controller.enqueue(
          encoder.encode(
            sseEvent("content_block_start", {
              type: "content_block_start",
              index: 0,
              content_block: { type: "text", text: "" },
            }),
          ),
        );
      }
      if (!finished) {
        controller.enqueue(
          encoder.encode(
            sseEvent("message_delta", {
              type: "message_delta",
              delta: { stop_reason: "end_turn" },
              usage: { output_tokens: outputTokens },
            }),
          ),
        );
        controller.enqueue(encoder.encode(sseEvent("message_stop", { type: "message_stop" })));
      }
    },
  });
}

function endpoint(baseUrl: string, path: string): URL {
  return new URL(`${baseUrl.replace(/\/+$/, "")}/${path.replace(/^\/+/, "")}`);
}

export function applyProviderAuth(
  url: URL,
  headers: Headers,
  style: AuthStyle,
  apiKey: string,
  presetId: string,
): void {
  if (style === "bearer") headers.set("authorization", `Bearer ${apiKey}`);
  if (style === "x-api-key") headers.set("x-api-key", apiKey);
  if (style === "query") url.searchParams.set("key", apiKey);
  const preset = getPreset(presetId);
  for (const [name, value] of Object.entries(preset.extraHeaders ?? {})) headers.set(name, value);
}

async function fetchWithTimeout(url: URL, init: RequestInit, timeoutMs: number): Promise<Response> {
  const controller = new AbortController();
  let timedOut = false;
  const timer = setTimeout(() => {
    timedOut = true;
    controller.abort();
  }, timeoutMs);
  try {
    return await fetch(url, { ...init, signal: controller.signal, redirect: "manual" });
  } catch (error) {
    if (timedOut) throw new Error("Upstream request timed out");
    throw error;
  } finally {
    clearTimeout(timer);
  }
}

const MODEL_TEST_PROTOCOLS: RouterProtocol[] = ["chat", "messages", "responses", "embeddings"];
const DEFAULT_MODEL_TEST_PROMPT = "Reply with exactly: OK";

export interface ProviderModelTestResult {
  ok: boolean;
  model: string;
  providerName: string;
  protocol: RouterProtocol;
  status: number;
  latencyMs: number;
  response: string;
  message: string;
}

function modelTestProtocol(presetId: string): RouterProtocol {
  const protocols = getPreset(presetId).protocols;
  const protocol = MODEL_TEST_PROTOCOLS.find((candidate) => protocols.includes(candidate));
  if (!protocol) throw new Error("Provider preset has no supported test protocol");
  return protocol;
}

function modelTestRequest(
  protocol: RouterProtocol,
  presetId: string,
  model: string,
  prompt: string,
): { path: string; body: Record<string, unknown> } {
  switch (protocol) {
    case "chat":
      return {
        path: "chat/completions",
        body: {
          model,
          messages: [{ role: "user", content: prompt }],
          ...(presetId === "openai" ? { max_completion_tokens: 96 } : { max_tokens: 96 }),
          stream: false,
        },
      };
    case "messages":
      return {
        path: "messages",
        body: { model, messages: [{ role: "user", content: prompt }], max_tokens: 96, stream: false },
      };
    case "responses":
      return {
        path: "responses",
        body: { model, input: prompt, max_output_tokens: 96, stream: false },
      };
    case "embeddings":
      return { path: "embeddings", body: { model, input: prompt } };
  }
}

async function readBoundedText(response: Response, maxBytes: number): Promise<{ text: string; truncated: boolean }> {
  if (!response.body) return { text: "", truncated: false };
  const reader = response.body.getReader();
  const decoder = new TextDecoder();
  let size = 0;
  let text = "";
  let truncated = false;
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      const remaining = maxBytes - size;
      if (remaining <= 0) {
        truncated = true;
        await reader.cancel();
        break;
      }
      const chunk = value.byteLength > remaining ? value.slice(0, remaining) : value;
      text += decoder.decode(chunk, { stream: true });
      size += chunk.byteLength;
      if (chunk.byteLength < value.byteLength) {
        truncated = true;
        await reader.cancel();
        break;
      }
    }
    text += decoder.decode();
  } finally {
    reader.releaseLock();
  }
  return { text, truncated };
}

function contentText(value: unknown): string {
  if (typeof value === "string") return value;
  if (!Array.isArray(value)) return "";
  return value
    .map((item) => {
      if (typeof item === "string") return item;
      if (!item || typeof item !== "object") return "";
      const content = item as { text?: unknown; content?: unknown; refusal?: unknown };
      if (typeof content.text === "string") return content.text;
      if (typeof content.content === "string") return content.content;
      if (typeof content.refusal === "string") return content.refusal;
      return "";
    })
    .filter(Boolean)
    .join("\n");
}

export function parseModelTestResponse(protocol: RouterProtocol, value: unknown): string {
  if (!value || typeof value !== "object") return "";
  const root = value as Record<string, unknown>;
  if (protocol === "chat") {
    const choices = Array.isArray(root.choices) ? root.choices : [];
    const first = choices[0] as { message?: { content?: unknown; refusal?: unknown }; text?: unknown } | undefined;
    return contentText(first?.message?.content) || contentText(first?.message?.refusal) || contentText(first?.text);
  }
  if (protocol === "messages") return contentText(root.content);
  if (protocol === "responses") {
    const direct = contentText(root.output_text);
    if (direct) return direct;
    const output = Array.isArray(root.output) ? root.output : [];
    return output
      .map((item) => contentText((item as { content?: unknown } | null)?.content))
      .filter(Boolean)
      .join("\n");
  }
  const data = Array.isArray(root.data) ? root.data : [];
  const embedding = (data[0] as { embedding?: unknown } | undefined)?.embedding;
  return Array.isArray(embedding) && embedding.length > 0 ? `Embedding generated (${embedding.length} dimensions).` : "";
}

function upstreamErrorMessage(text: string, apiKey: string): string {
  let detail = text;
  try {
    const parsed = JSON.parse(text) as { error?: { message?: unknown } | string; message?: unknown; detail?: unknown };
    detail =
      (typeof parsed.error === "string" ? parsed.error : typeof parsed.error?.message === "string" ? parsed.error.message : "") ||
      (typeof parsed.message === "string" ? parsed.message : "") ||
      (typeof parsed.detail === "string" ? parsed.detail : "") ||
      text;
  } catch {
    // Use the already bounded plain-text response.
  }
  if (apiKey) {
    detail = detail.split(apiKey).join("[redacted]");
    detail = detail.split(encodeURIComponent(apiKey)).join("[redacted]");
  }
  return detail.replace(/\s+/g, " ").trim().slice(0, 500);
}

export async function testProviderModel(
  provider: ProviderRow,
  encryptionKey: string,
  model: string,
  prompt = DEFAULT_MODEL_TEST_PROMPT,
): Promise<ProviderModelTestResult> {
  const protocol = modelTestProtocol(provider.preset);
  const startedAt = Date.now();
  const result = (values: Pick<ProviderModelTestResult, "ok" | "status" | "response" | "message">): ProviderModelTestResult => ({
    ...values,
    model,
    providerName: provider.name,
    protocol,
    latencyMs: Math.max(0, Date.now() - startedAt),
  });

  let apiKey = "";
  try {
    apiKey = await decryptSecret(provider.api_key_enc, encryptionKey);
    const request = modelTestRequest(protocol, provider.preset, model, prompt);
    let url: URL;
    if (provider.preset === "cloudflare-workers-ai" && !provider.base_url.includes("/ai/v1")) {
      const cleanBaseUrl = provider.base_url.replace(/\/+$/, "").replace(/\/ai\/run\/.+$/, "").replace(/\/ai\/run$/, "").replace(/\/ai$/, "");
      url = new URL(`${cleanBaseUrl}/ai/run/${model}`);
    } else {
      url = endpoint(provider.base_url, request.path);
    }
    const headers = new Headers({
      accept: "application/json",
      "content-type": "application/json",
      "user-agent": "TrueHieu-Router/1.0",
    });
    applyProviderAuth(url, headers, provider.auth_style, apiKey, provider.preset);
    const response = await fetchWithTimeout(
      url,
      { method: "POST", headers, body: JSON.stringify(request.body) },
      30_000,
    );

    if (!response.ok) {
      const body = await readBoundedText(response, 16 * 1024);
      const detail = upstreamErrorMessage(body.text, apiKey);
      return result({
        ok: false,
        status: response.status,
        response: "",
        message: detail ? `Provider returned ${response.status}: ${detail}` : `Provider returned HTTP ${response.status}.`,
      });
    }

    const body = await readBoundedText(response, 1024 * 1024);
    if (body.truncated) {
      return result({ ok: false, status: response.status, response: "", message: "Provider response was too large to inspect." });
    }
    let parsed: unknown;
    try {
      parsed = JSON.parse(body.text);
    } catch {
      return result({ ok: false, status: response.status, response: "", message: "Provider returned invalid JSON." });
    }
    const modelResponse = parseModelTestResponse(protocol, parsed).trim().slice(0, 4_000);
    if (!modelResponse) {
      return result({
        ok: false,
        status: response.status,
        response: "",
        message: "Provider returned successfully, but no readable model response was found.",
      });
    }
    return result({ ok: true, status: response.status, response: modelResponse, message: "Model responded successfully." });
  } catch (error) {
    const timedOut = error instanceof Error && error.message === "Upstream request timed out";
    return result({
      ok: false,
      status: 0,
      response: "",
      message: timedOut ? "Provider request timed out after 30 seconds." : "Could not call the provider.",
    });
  }
}

export async function fetchProviderModels(provider: ProviderRow, encryptionKey: string): Promise<string[]> {
  const apiKey = await decryptSecret(provider.api_key_enc, encryptionKey);
  const url = endpoint(provider.base_url, "models");
  const headers = new Headers({ accept: "application/json", "user-agent": "TrueHieu-Router/1.0" });
  applyProviderAuth(url, headers, provider.auth_style, apiKey, provider.preset);
  const response = await fetchWithTimeout(url, { method: "GET", headers }, 12_000);
  const text = await response.text();
  if (!response.ok) {
    let detail = text.slice(0, 300);
    try {
      const parsed = JSON.parse(text) as { error?: { message?: string } | string; message?: string };
      detail = typeof parsed.error === "string" ? parsed.error : parsed.error?.message ?? parsed.message ?? detail;
    } catch {
      // Keep the bounded text response.
    }
    throw new Error(`${response.status}: ${detail || response.statusText}`);
  }
  let data: unknown;
  try {
    data = JSON.parse(text);
  } catch {
    throw new Error("Provider returned invalid JSON from /models");
  }
  const root = data as { data?: Array<{ id?: string }>; models?: Array<{ name?: string; id?: string }> };
  const models = root.data?.map((item) => item.id).filter((value): value is string => Boolean(value)) ??
    root.models?.map((item) => item.id ?? item.name?.replace(/^models\//, "")).filter((value): value is string => Boolean(value)) ?? [];
  return [...new Set(models)].slice(0, 100);
}

export interface ProxyUpstreamInput {
  target: RouteTargetRow;
  path: string;
  body: Record<string, unknown>;
  encryptionKey: string;
  requestId: string;
  clientHeaders?: Headers;
  overrideApiKey?: string;
  overrideBaseUrl?: string | null;
}

export async function proxyUpstream(input: ProxyUpstreamInput): Promise<Response> {
  const apiKey = input.overrideApiKey
    ? input.overrideApiKey
    : await decryptSecret(input.target.api_key_enc, input.encryptionKey);
  const baseUrl = input.overrideBaseUrl ? input.overrideBaseUrl : input.target.base_url;
  let url: URL;
  if (input.target.provider_preset === "cloudflare-workers-ai" && !baseUrl.includes("/ai/v1")) {
    const cleanBaseUrl = baseUrl.replace(/\/+$/, "").replace(/\/ai\/run\/.+$/, "").replace(/\/ai\/run$/, "").replace(/\/ai$/, "");
    url = new URL(`${cleanBaseUrl}/ai/run/${input.target.model}`);
  } else {
    url = endpoint(baseUrl, input.path);
  }
  const headers = new Headers({
    accept: "application/json, text/event-stream",
    "content-type": "application/json",
    "user-agent": "TrueHieu-Router/1.0",
    "x-request-id": input.requestId,
  });
  for (const name of ["anthropic-beta", "openai-beta"]) {
    const value = input.clientHeaders?.get(name);
    if (value) headers.set(name, value.slice(0, 2_000));
  }
  applyProviderAuth(url, headers, input.target.auth_style, apiKey, input.target.provider_preset);
  return fetchWithTimeout(
    url,
    {
      method: "POST",
      headers,
      body: JSON.stringify({ ...input.body, model: input.target.model }),
    },
    10 * 60 * 1000,
  );
}

export function parseUsage(value: unknown): Usage {
  if (!value || typeof value !== "object") return { promptTokens: 0, completionTokens: 0 };
  const usage = (value as { usage?: Record<string, unknown> }).usage;
  if (!usage) return { promptTokens: 0, completionTokens: 0 };
  const prompt = Number(usage.prompt_tokens ?? usage.input_tokens ?? 0);
  const completion = Number(usage.completion_tokens ?? usage.output_tokens ?? 0);
  return {
    promptTokens: Number.isFinite(prompt) ? prompt : 0,
    completionTokens: Number.isFinite(completion) ? completion : 0,
  };
}

export async function readErrorResponse(response: Response): Promise<{ body: string; code: string }> {
  const body = await response.text();
  let code = `upstream_${response.status}`;
  try {
    const parsed = JSON.parse(body) as { error?: { code?: string; type?: string } | string };
    if (typeof parsed.error === "object") code = parsed.error.code ?? parsed.error.type ?? code;
  } catch {
    // Preserve the upstream body and generic status code.
  }
  return { body: body.slice(0, 256 * 1024), code };
}

export function retryableStatus(status: number): boolean {
  return status === 401 || status === 403 || status === 408 || status === 409 || status === 425 || status === 429 || status >= 500;
}

export function cooldownSeconds(status: number): number {
  if (status === 401 || status === 403) return 5 * 60;
  if (status === 429) return 90;
  if (status >= 500) return 30;
  return 0;
}

export async function inspectSseUsage(stream: ReadableStream<Uint8Array>): Promise<Usage> {
  const reader = stream.getReader();
  const decoder = new TextDecoder();
  let buffer = "";
  let usage: Usage = { promptTokens: 0, completionTokens: 0 };
  let inspectedBytes = 0;
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      inspectedBytes += value.byteLength;
      if (inspectedBytes > 10 * 1024 * 1024) continue;
      buffer += decoder.decode(value, { stream: true });
      const lines = buffer.split(/\r?\n/);
      buffer = lines.pop() ?? "";
      for (const line of lines) {
        if (!line.startsWith("data:")) continue;
        const data = line.slice(5).trim();
        if (!data || data === "[DONE]") continue;
        try {
          const candidate = parseUsage(JSON.parse(data));
          if (candidate.promptTokens || candidate.completionTokens) usage = candidate;
        } catch {
          // Ignore non-JSON event payloads.
        }
      }
    }
  } finally {
    reader.releaseLock();
  }
  return usage;
}

export function jsonError(status: number, message: string, code: string, requestId?: string): Response {
  return new Response(
    JSON.stringify({
      error: { message, type: "router_error", code, ...(requestId ? { request_id: requestId } : {}) },
    }),
    { status, headers: { "content-type": "application/json; charset=utf-8" } },
  );
}

export function responseWithRouterHeaders(response: Response, headers: Record<string, string>, body?: BodyInit | null): Response {
  const outputHeaders = new Headers();
  response.headers.forEach((value, name) => {
    const normalized = name.toLowerCase();
    if (
      normalized === "content-type" ||
      normalized === "cache-control" ||
      normalized === "retry-after" ||
      normalized === "openai-processing-ms" ||
      normalized === "request-id" ||
      normalized === "x-request-id" ||
      normalized.startsWith("x-ratelimit-") ||
      normalized.startsWith("ratelimit-")
    ) {
      outputHeaders.set(name, value);
    }
  });
  for (const [name, value] of Object.entries(headers)) outputHeaders.set(name, value);
  return new Response(body === undefined ? response.body : body, {
    status: response.status,
    statusText: response.statusText,
    headers: outputHeaders,
  });
}

export function encodeSseError(message: string): Uint8Array {
  return encoder.encode(`data: ${JSON.stringify({ error: { message, type: "router_error" } })}\n\ndata: [DONE]\n\n`);
}
