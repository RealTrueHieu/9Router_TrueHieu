import { afterEach, describe, expect, it, vi } from "vitest";
import { encryptSecret } from "../src/worker/security";
import type { ProviderRow } from "../src/worker/types";
import {
  adaptOpenAIChatResponse,
  applyProviderAuth,
  cooldownSeconds,
  inspectSseUsage,
  parseModelTestResponse,
  parseUsage,
  retryableStatus,
  testProviderModel,
} from "../src/worker/upstream";

function base64Url(bytes: Uint8Array): string {
  let binary = "";
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/g, "");
}

const encryptionKey = base64Url(new Uint8Array(32).fill(7));

async function provider(preset = "custom", authStyle: ProviderRow["auth_style"] = "bearer"): Promise<ProviderRow> {
  return {
    id: "provider-1",
    name: "Test Provider",
    slug: "test-provider",
    preset,
    base_url: "https://api.example.com/v1",
    api_key_enc: await encryptSecret("secret-model-key", encryptionKey),
    auth_style: authStyle,
    enabled: 1,
    last_test_status: "untested",
    last_test_message: null,
    last_test_at: null,
    cooldown_until: null,
    models_synced_at: null,
    created_at: "2026-01-01T00:00:00Z",
    updated_at: "2026-01-01T00:00:00Z",
  };
}

afterEach(() => vi.unstubAllGlobals());

describe("upstream routing helpers", () => {
  it("applies supported authentication styles", () => {
    const bearerUrl = new URL("https://api.example.com/v1/models");
    const bearerHeaders = new Headers();
    applyProviderAuth(bearerUrl, bearerHeaders, "bearer", "secret", "custom");
    expect(bearerHeaders.get("authorization")).toBe("Bearer secret");

    const keyUrl = new URL("https://api.anthropic.com/v1/models");
    const keyHeaders = new Headers();
    applyProviderAuth(keyUrl, keyHeaders, "x-api-key", "secret", "anthropic");
    expect(keyHeaders.get("x-api-key")).toBe("secret");
    expect(keyHeaders.get("anthropic-version")).toBe("2023-06-01");

    const queryUrl = new URL("https://api.example.com/models");
    applyProviderAuth(queryUrl, new Headers(), "query", "secret", "custom");
    expect(queryUrl.searchParams.get("key")).toBe("secret");
  });

  it("does not let client authentication headers replace provider authentication", () => {
    const url = new URL("https://api.example.com/v1/chat/completions");
    const headers = new Headers({ authorization: "Bearer client-key" });
    applyProviderAuth(url, headers, "bearer", "provider-key", "custom");
    expect(headers.get("authorization")).toBe("Bearer provider-key");
  });

  it("normalizes OpenAI and Anthropic usage", () => {
    expect(parseUsage({ usage: { prompt_tokens: 12, completion_tokens: 8 } })).toEqual({ promptTokens: 12, completionTokens: 8 });
    expect(parseUsage({ usage: { input_tokens: 4, output_tokens: 6 } })).toEqual({ promptTokens: 4, completionTokens: 6 });
  });

  it("classifies fallback errors and cooldowns", () => {
    expect(retryableStatus(400)).toBe(false);
    expect(retryableStatus(401)).toBe(true);
    expect(retryableStatus(429)).toBe(true);
    expect(retryableStatus(503)).toBe(true);
    expect(cooldownSeconds(401)).toBe(300);
    expect(cooldownSeconds(429)).toBe(90);
    expect(cooldownSeconds(503)).toBe(30);
  });

  it("extracts usage from fragmented SSE chunks", async () => {
    const encoder = new TextEncoder();
    const stream = new ReadableStream<Uint8Array>({
      start(controller) {
        controller.enqueue(encoder.encode('data: {"choices":[{"delta":{"content":"ok"}}]}\n'));
        controller.enqueue(encoder.encode('\ndata: {"usage":{"prompt_tokens":21,'));
        controller.enqueue(encoder.encode('"completion_tokens":9}}\n\ndata: [DONE]\n\n'));
        controller.close();
      },
    });
    await expect(inspectSseUsage(stream)).resolves.toEqual({ promptTokens: 21, completionTokens: 9 });
  });

  it("tests OpenAI-compatible chat models with provider authentication", async () => {
    const fetchMock = vi.fn(async (input: URL | RequestInfo, init?: RequestInit) => {
      expect(String(input)).toBe("https://api.example.com/v1/chat/completions");
      expect(new Headers(init?.headers).get("authorization")).toBe("Bearer secret-model-key");
      expect(JSON.parse(String(init?.body))).toEqual({
        model: "model-a",
        messages: [{ role: "user", content: "Say hello" }],
        max_completion_tokens: 96,
        stream: false,
      });
      return Response.json({ choices: [{ message: { content: "Hello from the model" } }] });
    });
    vi.stubGlobal("fetch", fetchMock);

    const result = await testProviderModel(await provider("openai"), encryptionKey, "model-a", "Say hello");
    expect(result).toMatchObject({
      ok: true,
      model: "model-a",
      providerName: "Test Provider",
      protocol: "chat",
      status: 200,
      response: "Hello from the model",
      message: "Model responded successfully.",
    });
    expect(result.latencyMs).toBeGreaterThanOrEqual(0);
  });

  it("uses Anthropic Messages and extracts text blocks", async () => {
    vi.stubGlobal("fetch", vi.fn(async (input: URL | RequestInfo, init?: RequestInit) => {
      expect(String(input)).toBe("https://api.example.com/v1/messages");
      const headers = new Headers(init?.headers);
      expect(headers.get("x-api-key")).toBe("secret-model-key");
      expect(headers.get("anthropic-version")).toBe("2023-06-01");
      return Response.json({ content: [{ type: "text", text: "Claude says OK" }] });
    }));

    await expect(testProviderModel(await provider("anthropic", "x-api-key"), encryptionKey, "claude-test")).resolves.toMatchObject({
      ok: true,
      protocol: "messages",
      response: "Claude says OK",
    });
  });

  it("extracts Responses API text and embedding dimensions", () => {
    expect(parseModelTestResponse("responses", {
      output: [{ type: "message", content: [{ type: "output_text", text: "Response API says OK" }] }],
    })).toBe("Response API says OK");
    expect(parseModelTestResponse("embeddings", {
      data: [{ embedding: [0.1, 0.2, 0.3, 0.4] }],
    })).toBe("Embedding generated (4 dimensions).");
  });

  it("bounds and redacts upstream error details", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => new Response(
      JSON.stringify({ error: { message: `Rejected secret-model-key ${"x".repeat(2_000)}` } }),
      { status: 401, headers: { "content-type": "application/json" } },
    )));
    const result = await testProviderModel(await provider(), encryptionKey, "model-a");
    expect(result).toMatchObject({ ok: false, status: 401, response: "" });
    expect(result.message).toContain("[redacted]");
    expect(result.message).not.toContain("secret-model-key");
    expect(result.message.length).toBeLessThanOrEqual(523);
  });

  it("adapts OpenAI response with null/empty content to Anthropic without crashing", () => {
    const withNullContent = adaptOpenAIChatResponse({
      id: "chatcmpl-test-1",
      choices: [{ message: { content: null, role: "assistant" }, finish_reason: "stop" }],
      usage: { prompt_tokens: 10, completion_tokens: 0 },
    }, "openai/gpt-oss-120b");
    expect(withNullContent.type).toBe("message");
    expect(withNullContent.role).toBe("assistant");
    expect(withNullContent.content).toEqual([{ type: "text", text: "" }]);
    expect(withNullContent.model).toBe("openai/gpt-oss-120b");

    const withEmptyString = adaptOpenAIChatResponse({
      id: "chatcmpl-test-2",
      choices: [{ message: { content: "", role: "assistant" }, finish_reason: "stop" }],
      usage: { prompt_tokens: 5, completion_tokens: 0 },
    }, "deepseek-ai/deepseek-v4-pro");
    expect(withEmptyString.content).toEqual([{ type: "text", text: "" }]);
  });
});
