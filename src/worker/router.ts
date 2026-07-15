import { Hono } from "hono";
import {
  clearCooldown,
  getApiKeyByHash,
  incrementKeyRequestCount,
  listModelEntries,
  logRequest,
  recordKeyError,
  recordKeySuccess,
  resolveTargets,
  selectAvailableApiKey,
  setCooldown,
  touchApiKey,
  getModelBaseUrl,
} from "./db";
import { supportsProtocol, type RouterProtocol } from "./presets";
import { bearerToken, decryptSecret, sha256Hex } from "./security";
import type { AppBindings, ProviderApiKeyRow, RequestLogInput, RouteTargetRow, Usage } from "./types";
import {
  adaptAnthropicMessagesRequest,
  adaptAnthropicMessagesRequestStream,
  adaptOpenAIChatResponse,
  createAnthropicStreamTransformer,
  cooldownSeconds,
  inspectSseUsage,
  jsonError,
  parseUsage,
  ProtocolAdapterError,
  proxyUpstream,
  readErrorResponse,
  responseWithRouterHeaders,
  retryableStatus,
  upstreamProtocolMode,
  type UpstreamProtocolMode,
} from "./upstream";
import { jsonBody, requiredString } from "./validation";

export const routerApi = new Hono<AppBindings>();

routerApi.options("/*", (c) => new Response(null, { status: 204 }));

routerApi.use("/*", async (c, next) => {
  if (c.req.method === "OPTIONS") return next();
  const token = bearerToken(c.req.raw) ?? c.req.header("x-api-key") ?? null;
  if (!token) return c.json({ error: { message: "Missing router API key", type: "authentication_error", code: "missing_api_key" } }, 401);
  const hash = await sha256Hex(token);
  const apiKey = await getApiKeyByHash(c.env.DB, hash);
  if (!apiKey) return c.json({ error: { message: "Invalid router API key", type: "authentication_error", code: "invalid_api_key" } }, 401);
  c.set("apiKeyId", apiKey.id);
  c.executionCtx.waitUntil(touchApiKey(c.env.DB, apiKey.id));
  return next();
});

routerApi.get("/models", async (c) => {
  const data = await listModelEntries(c.env.DB);
  return c.json({ object: "list", data });
});

const PATHS: Record<string, { upstreamPath: string; protocol: RouterProtocol }> = {
  "/chat/completions": { upstreamPath: "chat/completions", protocol: "chat" },
  "/responses": { upstreamPath: "responses", protocol: "responses" },
  "/messages": { upstreamPath: "messages", protocol: "messages" },
  "/messages/count_tokens": { upstreamPath: "messages/count_tokens", protocol: "messages" },
  "/embeddings": { upstreamPath: "embeddings", protocol: "embeddings" },
};

routerApi.post("/*", async (c) => {
  const path = c.req.path.replace(/^\/v1/, "");
  const targetPath = PATHS[path];
  if (!targetPath) return c.json({ error: { message: `Unsupported endpoint: /v1${path}`, type: "invalid_request_error", code: "unsupported_endpoint" } }, 404);

  const body = await jsonBody(c.req.raw, 8 * 1024 * 1024);
  const requestedModel = requiredString(body.model, "model", 300);
  const requestId = c.get("requestId") || crypto.randomUUID();
  const resolution = await resolveTargets(c.env.DB, requestedModel);
  const routeUsesMessagesAdapter =
    resolution.routeProtocol === "chat" &&
    targetPath.protocol === "messages" &&
    targetPath.upstreamPath === "messages" &&
    resolution.targets.some(
      (target) => upstreamProtocolMode(target.provider_preset, targetPath.protocol, targetPath.upstreamPath) === "anthropic-messages-to-chat",
    );
  if (resolution.routeProtocol && resolution.routeProtocol !== targetPath.protocol && !routeUsesMessagesAdapter) {
    return jsonError(
      422,
      `Route '${requestedModel}' is configured for ${resolution.routeProtocol}, not /v1${path}`,
      "route_protocol_mismatch",
      requestId,
    );
  }
  if (!resolution.targets.length) {
    return jsonError(404, `No route or provider matched model '${requestedModel}'`, "model_not_found", requestId);
  }
  const protocolTargets = resolution.targets
    .map((target) => ({
      target,
      mode: upstreamProtocolMode(target.provider_preset, targetPath.protocol, targetPath.upstreamPath),
    }))
    .filter((candidate): candidate is { target: RouteTargetRow; mode: UpstreamProtocolMode } => candidate.mode !== null);
  if (!protocolTargets.length) {
    return jsonError(422, `No target in '${requestedModel}' supports /v1${path}`, "protocol_not_supported", requestId);
  }

  const streaming = body.stream === true;

  const now = Date.now();
  const activeTargets = protocolTargets.filter(
    ({ target }) => !target.cooldown_until || new Date(target.cooldown_until).getTime() <= now,
  );
  if (!activeTargets.length) {
    return jsonError(503, `Every target in '${requestedModel}' is cooling down`, "all_targets_cooling_down", requestId);
  }

  let lastFailure: { response: Response; body: string; code: string; target: RouteTargetRow; index: number } | null = null;
  let adaptedChatBody: Record<string, unknown> | null = null;
  for (let index = 0; index < activeTargets.length; index += 1) {
    const { target, mode } = activeTargets[index];
    let upstreamPath = targetPath.upstreamPath;
    let upstreamBody = body;
    if (mode === "anthropic-messages-to-chat") {
      try {
        adaptedChatBody ??= streaming
          ? adaptAnthropicMessagesRequestStream(body)
          : adaptAnthropicMessagesRequest(body);
        upstreamBody = adaptedChatBody;
        upstreamPath = "chat/completions";
      } catch (error) {
        if (error instanceof ProtocolAdapterError) return jsonError(400, error.message, error.code, requestId);
        throw error;
      }
    }
    const startedAt = Date.now();
    let upstream: Response | null = null;
    let usedApiKey: string | null = null;
    let usedApiKeyRow: ProviderApiKeyRow | null = null;
    try {
      let keyAttempt = 0;
      const maxKeyAttempts = 5; // Try up to 5 different keys
      while (keyAttempt < maxKeyAttempts) {
        const apiKeyRow = await selectAvailableApiKey(c.env.DB, target.provider_id);
        if (!apiKeyRow) {
          // No available API keys for this provider
          break;
        }
        const overrideKey = await decryptSecret(apiKeyRow.api_key_enc, c.env.ENCRYPTION_KEY);
        const modelBaseUrl = await getModelBaseUrl(c.env.DB, target.provider_id, target.model);
        const attempt = await proxyUpstream({
          target,
          path: upstreamPath,
          body: upstreamBody,
          encryptionKey: c.env.ENCRYPTION_KEY,
          requestId,
          clientHeaders: c.req.raw.headers,
          overrideApiKey: overrideKey ?? undefined,
          overrideBaseUrl: modelBaseUrl ?? apiKeyRow.base_url ?? undefined,
        });
        if (attempt.ok) {
          upstream = attempt;
          usedApiKey = overrideKey;
          usedApiKeyRow = apiKeyRow;
          c.executionCtx.waitUntil(
            Promise.all([
              incrementKeyRequestCount(c.env.DB, apiKeyRow.id),
              recordKeySuccess(c.env.DB, apiKeyRow.id),
            ]).then(() => undefined),
          );
          break;
        }

        // Handle retryable errors - record error and try next key
        const isRetryable = retryableStatus(attempt.status) || attempt.status === 429;
        if (apiKeyRow) {
          const errorCode = `upstream_${attempt.status}`;
          // Await DB updates so the next selectAvailableApiKey call gets a different key
          await Promise.all([
            incrementKeyRequestCount(c.env.DB, apiKeyRow.id),
            recordKeyError(c.env.DB, apiKeyRow.id, errorCode, attempt.status),
          ]);
        }

        if (!isRetryable || keyAttempt >= maxKeyAttempts - 1) {
          upstream = attempt;
          usedApiKeyRow = apiKeyRow;
          break;
        }
        keyAttempt += 1;
      }
      if (!upstream) {
        // No available keys or all attempts failed
        throw new Error("No available API keys for provider");
      }
    } catch (error) {
      const latencyMs = Date.now() - startedAt;
      const code = error instanceof DOMException && error.name === "AbortError" ? "upstream_timeout" : "upstream_unreachable";
      c.executionCtx.waitUntil(
        Promise.all([
          logRequest(c.env.DB, {
            id: crypto.randomUUID(),
            requestId,
            routeSlug: resolution.routeSlug,
            providerId: target.provider_id,
            providerName: target.provider_name,
            model: target.model,
            status: 599,
            fallbackIndex: index,
            latencyMs,
            promptTokens: 0,
            completionTokens: 0,
            errorCode: code,
          }),
          setCooldown(c.env.DB, target.provider_id, 30),
        ]).then(() => undefined),
      );
      lastFailure = {
        response: jsonError(502, "Could not reach upstream provider", code, requestId),
        body: JSON.stringify({ error: { message: "Could not reach upstream provider", type: "router_error", code, request_id: requestId } }),
        code,
        target,
        index,
      };
      continue;
    }
    const latencyMs = Date.now() - startedAt;
    const commonLog: Omit<RequestLogInput, "id" | "status" | "promptTokens" | "completionTokens"> = {
      requestId,
      routeSlug: resolution.routeSlug,
      providerId: target.provider_id,
      providerName: target.provider_name,
      model: target.model,
      fallbackIndex: index,
      latencyMs,
    };

    try {
      if (upstream.ok) {
        c.executionCtx.waitUntil(clearCooldown(c.env.DB, target.provider_id));
        const routerHeaders = {
          "x-9router-request-id": requestId,
          "x-9router-provider": target.provider_slug,
          "x-9router-model": target.model,
          "x-9router-fallback-index": String(index),
        };
        const contentType = upstream.headers.get("content-type") ?? "";
        if (mode === "anthropic-messages-to-chat" && streaming && upstream.body) {
          const transformed = upstream.body.pipeThrough(createAnthropicStreamTransformer(requestedModel));
          return responseWithRouterHeaders(
            upstream,
            { ...routerHeaders, "content-type": "text/event-stream; charset=utf-8" },
            transformed,
          );
        }
        if (mode === "anthropic-messages-to-chat") {
          let responseBody: string;
          let upstreamValue: unknown;
          try {
            if (contentType.includes("text/event-stream")) {
              throw new ProtocolAdapterError(
                "OpenAI-compatible provider unexpectedly returned an SSE stream for a non-streaming request.",
                "protocol_adapter_invalid_response",
              );
            }
            const rawBody = await upstream.text();
            upstreamValue = JSON.parse(rawBody);
            responseBody = JSON.stringify(adaptOpenAIChatResponse(upstreamValue, requestedModel));
          } catch (error) {
            const adapterError = error instanceof ProtocolAdapterError
              ? error
              : new ProtocolAdapterError(
                "OpenAI-compatible provider returned invalid JSON.",
                "protocol_adapter_invalid_response",
              );
            c.executionCtx.waitUntil(
              logRequest(c.env.DB, {
                ...commonLog,
                id: crypto.randomUUID(),
                status: 502,
                promptTokens: 0,
                completionTokens: 0,
                errorCode: adapterError.code,
              }),
            );
            const failureResponse = jsonError(502, adapterError.message, adapterError.code, requestId);
            lastFailure = {
              response: failureResponse,
              body: await failureResponse.clone().text(),
              code: adapterError.code,
              target,
              index,
            };
            continue;
          }
          c.executionCtx.waitUntil(
            logRequest(c.env.DB, {
              ...commonLog,
              id: crypto.randomUUID(),
              status: upstream.status,
              ...parseUsage(upstreamValue),
            }),
          );
          return responseWithRouterHeaders(upstream, routerHeaders, responseBody);
        }
        if (upstream.body && contentType.includes("text/event-stream")) {
          const [clientStream, inspectionStream] = upstream.body.tee();
          c.executionCtx.waitUntil(
            inspectSseUsage(inspectionStream)
              .catch((): Usage => ({ promptTokens: 0, completionTokens: 0 }))
              .then((usage) =>
                logRequest(c.env.DB, {
                  ...commonLog,
                  id: crypto.randomUUID(),
                  status: upstream.status,
                  ...usage,
                }),
              ),
          );
          return responseWithRouterHeaders(upstream, routerHeaders, clientStream);
        }

        const responseBody = await upstream.text();
        let usage: Usage = { promptTokens: 0, completionTokens: 0 };
        try {
          usage = parseUsage(JSON.parse(responseBody));
        } catch {
          // Preserve successful non-JSON responses while recording zero usage.
        }
        c.executionCtx.waitUntil(
          logRequest(c.env.DB, {
            ...commonLog,
            id: crypto.randomUUID(),
            status: upstream.status,
            ...usage,
          }),
        );
        return responseWithRouterHeaders(upstream, routerHeaders, responseBody);
      }

      const failure = await readErrorResponse(upstream);
      c.executionCtx.waitUntil(
        logRequest(c.env.DB, {
          ...commonLog,
          id: crypto.randomUUID(),
          status: upstream.status,
          promptTokens: 0,
          completionTokens: 0,
          errorCode: failure.code,
        }),
      );
      const cooldown = cooldownSeconds(upstream.status);
      if (cooldown) c.executionCtx.waitUntil(setCooldown(c.env.DB, target.provider_id, cooldown));
      lastFailure = { response: upstream, body: failure.body, code: failure.code, target, index };
      if (!retryableStatus(upstream.status)) break;
    } catch (error) {
      const latencyMs = Date.now() - startedAt;
      const code = error instanceof DOMException && error.name === "AbortError" ? "upstream_timeout" : "upstream_unreachable";
      c.executionCtx.waitUntil(
        Promise.all([
          logRequest(c.env.DB, {
            id: crypto.randomUUID(),
            requestId,
            routeSlug: resolution.routeSlug,
            providerId: target.provider_id,
            providerName: target.provider_name,
            model: target.model,
            status: 599,
            fallbackIndex: index,
            latencyMs,
            promptTokens: 0,
            completionTokens: 0,
            errorCode: code,
          }),
          setCooldown(c.env.DB, target.provider_id, 30),
        ]).then(() => undefined),
      );
      lastFailure = {
        response: jsonError(502, "Could not reach upstream provider", code, requestId),
        body: JSON.stringify({ error: { message: "Could not reach upstream provider", type: "router_error", code, request_id: requestId } }),
        code,
        target,
        index,
      };
    }
  }

  if (lastFailure) {
    return responseWithRouterHeaders(
      lastFailure.response,
      {
        "x-9router-request-id": requestId,
        "x-9router-provider": lastFailure.target.provider_slug,
        "x-9router-model": lastFailure.target.model,
        "x-9router-fallback-index": String(lastFailure.index),
      },
      lastFailure.body,
    );
  }
  return jsonError(503, "No route target was available", "no_available_target", requestId);
});
