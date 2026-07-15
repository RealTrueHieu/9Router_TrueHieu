import { Hono } from "hono";
import {
  createProviderApiKey,
  dashboardData,
  deleteProvider,
  deleteProviderApiKey,
  getProvider,
  listProviderApiKeys,
  listProviderModels,
  listProviders,
  listRoutes,
  providerModelStatements,
  providerView,
  recentLogs,
  replaceProviderModelStatements,
  replaceProviderModels,
  syncDiscoveredProviderModels,
  updateProviderApiKey,
} from "./db";
import { getPreset, PROVIDER_PRESETS, supportsProtocol, type RouterProtocol } from "./presets";
import { bearerToken, constantTimeEqual, createSession, decryptSecret, encryptSecret, hashIp, randomToken, sha256Hex, verifySession } from "./security";
import type { AppBindings, ProviderRow } from "./types";
import { fetchProviderModels, testProviderModel } from "./upstream";
import { authStyle, booleanValue, InputError, jsonBody, optionalString, requiredString, slug, upstreamUrl } from "./validation";

export const adminApi = new Hono<AppBindings>();

adminApi.use("/*", async (c, next) => {
  if (c.req.method === "OPTIONS") return next();
  if (c.req.path.endsWith("/auth/login")) return next();
  const token = bearerToken(c.req.raw);
  const session = token ? await verifySession(token, c.env.SESSION_SECRET) : null;
  if (!session) return c.json({ error: { message: "Session expired", code: "unauthorized" } }, 401);
  c.set("admin", session);
  return next();
});

adminApi.post("/auth/login", async (c) => {
  if (!/^[a-f0-9]{64}$/i.test(c.env.ADMIN_PASSWORD_HASH ?? "") || !c.env.SESSION_SECRET) {
    return c.json({ error: { message: "Admin authentication is not configured", code: "auth_not_configured" } }, 503);
  }
  const ipHash = await hashIp(c.req.raw, c.env);
  const recentFailures = await c.env.DB
    .prepare("SELECT COUNT(*) AS count FROM auth_attempts WHERE ip_hash = ? AND success = 0 AND created_at >= datetime('now', '-10 minutes')")
    .bind(ipHash)
    .first<{ count: number }>();
  if ((recentFailures?.count ?? 0) >= 6) {
    return c.json({ error: { message: "Too many login attempts. Try again later.", code: "rate_limited" } }, 429, { "retry-after": "600" });
  }

  const body = await jsonBody(c.req.raw, 16 * 1024);
  const password = requiredString(body.password, "password", 500);
  const actualHash = await sha256Hex(password);
  const success = constantTimeEqual(actualHash.toLowerCase(), c.env.ADMIN_PASSWORD_HASH.toLowerCase());
  await c.env.DB
    .prepare("INSERT INTO auth_attempts (id, ip_hash, success) VALUES (?, ?, ?)")
    .bind(crypto.randomUUID(), ipHash, success ? 1 : 0)
    .run();
  if (!success) return c.json({ error: { message: "Incorrect password", code: "invalid_credentials" } }, 401);

  c.executionCtx.waitUntil(
    c.env.DB.prepare("DELETE FROM auth_attempts WHERE ip_hash = ? AND success = 0").bind(ipHash).run().then(() => undefined),
  );
  return c.json(await createSession(c.env.SESSION_SECRET));
});

adminApi.get("/auth/me", (c) => c.json({ authenticated: true, expiresAt: new Date(c.get("admin").exp * 1000).toISOString() }));
adminApi.post("/auth/logout", (c) => c.json({ ok: true }));

adminApi.get("/dashboard", async (c) => c.json(await dashboardData(c.env.DB)));
adminApi.get("/presets", (c) => c.json({ presets: PROVIDER_PRESETS }));

function parseModelIds(value: unknown, fallback: string[] = []): Array<{ value: string; baseUrl?: string }> {
  if (value === undefined) return fallback.map((m) => ({ value: m }));
  if (!Array.isArray(value)) throw new InputError("models must be an array", "models");
  const models: Array<{ value: string; baseUrl?: string }> = value.map((model, index) => {
    if (typeof model === "string") {
      return { value: requiredString(model, `models[${index}]`, 300) };
    }
    if (model && typeof model === "object") {
      const record = model as Record<string, unknown>;
      return {
        value: requiredString(record.value, `models[${index}].value`, 300),
        baseUrl: typeof record.baseUrl === "string" ? record.baseUrl || undefined : undefined,
      };
    }
    throw new InputError(`models[${index}] must be a string or object`, "models");
  });
  return [...new Map(models.map((m) => [m.value, m])).values()].slice(0, 80);
}

function parseRouteProtocol(value: unknown, fallback: RouterProtocol = "chat"): RouterProtocol {
  const candidate = value ?? fallback;
  if (candidate === "chat" || candidate === "responses" || candidate === "messages" || candidate === "embeddings") return candidate;
  throw new InputError("protocol is invalid", "protocol");
}

adminApi.get("/providers", async (c) => {
  const [providers, models] = await Promise.all([listProviders(c.env.DB), listProviderModels(c.env.DB)]);
  return c.json({ providers: providers.map((provider) => providerView(provider, models.filter((model) => model.provider_id === provider.id))) });
});

adminApi.post("/providers", async (c) => {
  const body = await jsonBody(c.req.raw);
  const preset = requiredString(body.preset ?? "custom", "preset", 50);
  if (!PROVIDER_PRESETS.some((item) => item.id === preset)) throw new InputError("preset is invalid", "preset");
  const presetConfig = getPreset(preset);
  const models = parseModelIds(body.models, presetConfig.suggestedModels);
  const apiKey = optionalString(body.apiKey, "apiKey", 20_000) ?? "";
  const id = crypto.randomUUID();
  await c.env.DB.batch([
    c.env.DB.prepare(
      `INSERT INTO providers
       (id, name, slug, preset, base_url, api_key_enc, auth_style, enabled)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
    )
    .bind(
      id,
      requiredString(body.name, "name", 100),
      slug(body.slug),
      preset,
      upstreamUrl(body.baseUrl),
      await encryptSecret(apiKey, c.env.ENCRYPTION_KEY),
      authStyle(body.authStyle),
      booleanValue(body.enabled) ? 1 : 0,
    ),
    ...providerModelStatements(c.env.DB, id, models, body.models === undefined ? "suggested" : "manual"),
  ]);
  const provider = await getProvider(c.env.DB, id);
  return c.json({ provider: providerView(provider as ProviderRow, await listProviderModels(c.env.DB, id)) }, 201);
});

adminApi.put("/providers/:id", async (c) => {
  const current = await getProvider(c.env.DB, c.req.param("id"));
  if (!current) return c.json({ error: { message: "Provider not found", code: "not_found" } }, 404);
  const body = await jsonBody(c.req.raw);
  const preset = requiredString(body.preset ?? current.preset, "preset", 50);
  if (!PROVIDER_PRESETS.some((item) => item.id === preset)) throw new InputError("preset is invalid", "preset");
  let encryptedKey = current.api_key_enc;
  if (typeof body.apiKey === "string") {
    encryptedKey = await encryptSecret(body.apiKey.trim(), c.env.ENCRYPTION_KEY);
  }
  const modelInput = body.models === undefined ? null : parseModelIds(body.models);
  const statements: D1PreparedStatement[] = [c.env.DB.prepare(
      `UPDATE providers
       SET name = ?, slug = ?, preset = ?, base_url = ?, api_key_enc = ?, auth_style = ?, enabled = ?,
           last_test_status = CASE WHEN api_key_enc <> ? OR base_url <> ? THEN 'untested' ELSE last_test_status END,
           updated_at = CURRENT_TIMESTAMP
       WHERE id = ?`,
    )
    .bind(
      requiredString(body.name ?? current.name, "name", 100),
      slug(body.slug ?? current.slug),
      preset,
      upstreamUrl(body.baseUrl ?? current.base_url),
      encryptedKey,
      authStyle(body.authStyle ?? current.auth_style),
      booleanValue(body.enabled, Boolean(current.enabled)) ? 1 : 0,
      encryptedKey,
      upstreamUrl(body.baseUrl ?? current.base_url),
      current.id,
    )];
  if (modelInput) {
    statements.push(...replaceProviderModelStatements(c.env.DB, current.id, modelInput));
  }
  await c.env.DB.batch(statements);
  const provider = await getProvider(c.env.DB, current.id);
  return c.json({ provider: providerView(provider as ProviderRow, await listProviderModels(c.env.DB, current.id)) });
});

adminApi.delete("/providers/:id", async (c) => {
  const id = c.req.param("id");
  const usedBy = await c.env.DB.prepare("SELECT COUNT(*) AS count FROM route_targets WHERE provider_id = ?").bind(id).first<{ count: number }>();
  if ((usedBy?.count ?? 0) > 0) {
    return c.json({ error: { message: "Remove this provider from fallback routes first", code: "provider_in_use" } }, 409);
  }
  if (!(await deleteProvider(c.env.DB, id))) return c.json({ error: { message: "Provider not found", code: "not_found" } }, 404);
  return c.json({ ok: true });
});

adminApi.post("/providers/:id/test", async (c) => {
  const provider = await getProvider(c.env.DB, c.req.param("id"));
  if (!provider) return c.json({ error: { message: "Provider not found", code: "not_found" } }, 404);
  try {
    let providerWithKey = { ...provider };
    let decrypted = "";
    try {
      decrypted = await decryptSecret(provider.api_key_enc, c.env.ENCRYPTION_KEY);
    } catch {
      // ignore
    }
    if (!decrypted) {
      const keys = await listProviderApiKeys(c.env.DB, provider.id);
      const activeKey = keys.find((k) => k.enabled);
      if (activeKey) {
        providerWithKey.api_key_enc = activeKey.api_key_enc;
        if (activeKey.base_url) {
          providerWithKey.base_url = activeKey.base_url;
        }
      }
    }
    const models = await fetchProviderModels(providerWithKey, c.env.ENCRYPTION_KEY);
    const message = models.length ? `Connected. ${models.length} models available.` : "Connected. The provider returned no model list.";
    await c.env.DB
      .prepare(
        `UPDATE providers SET last_test_status = 'healthy', last_test_message = ?, last_test_at = CURRENT_TIMESTAMP,
         cooldown_until = NULL, updated_at = CURRENT_TIMESTAMP WHERE id = ?`,
      )
      .bind(message, provider.id)
      .run();
    await syncDiscoveredProviderModels(c.env.DB, provider.id, models.slice(0, 80));
    const catalog = await listProviderModels(c.env.DB, provider.id);
    return c.json({
      ok: true,
      message,
      discoveredCount: models.length,
      models: catalog.filter((model) => model.enabled).map((model) => model.model_id),
    });
  } catch (error) {
    const message = (error instanceof Error ? error.message : "Connection test failed").slice(0, 500);
    await c.env.DB
      .prepare(
        `UPDATE providers SET last_test_status = 'failed', last_test_message = ?, last_test_at = CURRENT_TIMESTAMP,
         updated_at = CURRENT_TIMESTAMP WHERE id = ?`,
      )
      .bind(message, provider.id)
      .run();
    return c.json({ ok: false, message, models: [] });
  }
});

adminApi.get("/providers/:id/models", async (c) => {
  const provider = await getProvider(c.env.DB, c.req.param("id"));
  if (!provider) return c.json({ error: { message: "Provider not found", code: "not_found" } }, 404);
  const models = await listProviderModels(c.env.DB, provider.id);
  return c.json({ models: models.filter((model) => model.enabled).map((model) => model.model_id), syncedAt: provider.models_synced_at });
});

adminApi.put("/providers/:id/models", async (c) => {
  const provider = await getProvider(c.env.DB, c.req.param("id"));
  if (!provider) return c.json({ error: { message: "Provider not found", code: "not_found" } }, 404);
  const body = await jsonBody(c.req.raw);
  const models = parseModelIds(body.models);
  await c.env.DB.batch(replaceProviderModelStatements(c.env.DB, provider.id, models));
  return c.json({ models });
});

adminApi.post("/providers/:id/models/test", async (c) => {
  const provider = await getProvider(c.env.DB, c.req.param("id"));
  if (!provider) return c.json({ error: { message: "Provider not found", code: "not_found" } }, 404);
  const body = await jsonBody(c.req.raw, 32 * 1024);
  const model = requiredString(body.model, "model", 300);
  const prompt = body.prompt === undefined ? undefined : requiredString(body.prompt, "prompt", 4_000);
  
  let providerWithKey = { ...provider };
  let decrypted = "";
  try {
    decrypted = await decryptSecret(provider.api_key_enc, c.env.ENCRYPTION_KEY);
  } catch {
    // ignore
  }
  if (!decrypted) {
    const keys = await listProviderApiKeys(c.env.DB, provider.id);
    const activeKey = keys.find((k) => k.enabled);
    if (activeKey) {
      providerWithKey.api_key_enc = activeKey.api_key_enc;
      if (activeKey.base_url) {
        providerWithKey.base_url = activeKey.base_url;
      }
    }
  }
  return c.json(await testProviderModel(providerWithKey, c.env.ENCRYPTION_KEY, model, prompt));
});

adminApi.get("/routes", async (c) => c.json({ routes: await listRoutes(c.env.DB) }));

function parseTargets(value: unknown): Array<{ providerId: string; model: string }> {
  if (!Array.isArray(value) || value.length === 0) throw new InputError("At least one fallback target is required", "targets");
  if (value.length > 12) throw new InputError("A route supports at most 12 targets", "targets");
  return value.map((item, index) => {
    if (!item || typeof item !== "object") throw new InputError(`targets[${index}] is invalid`, "targets");
    const target = item as Record<string, unknown>;
    return {
      providerId: requiredString(target.providerId, `targets[${index}].providerId`, 100),
      model: requiredString(target.model, `targets[${index}].model`, 300),
    };
  });
}

async function ensureProvidersExist(
  db: D1Database,
  targets: Array<{ providerId: string; model: string }>,
  protocol: RouterProtocol,
): Promise<void> {
  const uniqueIds = [...new Set(targets.map((target) => target.providerId))];
  for (const id of uniqueIds) {
    const provider = await db.prepare("SELECT id, preset FROM providers WHERE id = ?").bind(id).first<{ id: string; preset: string }>();
    if (!provider) throw new InputError("One or more route providers no longer exist", "targets");
    if (!supportsProtocol(provider.preset, protocol)) {
      throw new InputError(`Provider '${provider.preset}' does not support ${protocol}`, "targets");
    }
  }
}

adminApi.post("/routes", async (c) => {
  const body = await jsonBody(c.req.raw);
  const targets = parseTargets(body.targets);
  const protocol = parseRouteProtocol(body.protocol);
  await ensureProvidersExist(c.env.DB, targets, protocol);
  const id = crypto.randomUUID();
  const statements: D1PreparedStatement[] = [
    c.env.DB
      .prepare("INSERT INTO routes (id, name, slug, description, protocol, enabled) VALUES (?, ?, ?, ?, ?, ?)")
      .bind(
        id,
        requiredString(body.name, "name", 100),
        slug(body.slug),
        optionalString(body.description, "description", 500),
        protocol,
        booleanValue(body.enabled) ? 1 : 0,
      ),
  ];
  targets.forEach((target, position) => {
    statements.push(
      c.env.DB
        .prepare("INSERT INTO route_targets (id, route_id, provider_id, model, position) VALUES (?, ?, ?, ?, ?)")
        .bind(crypto.randomUUID(), id, target.providerId, target.model, position),
    );
  });
  await c.env.DB.batch(statements);
  const route = (await listRoutes(c.env.DB)).find((item) => item.id === id);
  return c.json({ route }, 201);
});

adminApi.put("/routes/:id", async (c) => {
  const id = c.req.param("id");
  const current = await c.env.DB.prepare("SELECT * FROM routes WHERE id = ?").bind(id).first<{
    id: string;
    name: string;
    slug: string;
    description: string;
    protocol: RouterProtocol;
    enabled: number;
  }>();
  if (!current) return c.json({ error: { message: "Route not found", code: "not_found" } }, 404);
  const body = await jsonBody(c.req.raw);
  const targets = parseTargets(body.targets);
  const protocol = parseRouteProtocol(body.protocol, current.protocol);
  await ensureProvidersExist(c.env.DB, targets, protocol);
  const statements: D1PreparedStatement[] = [
    c.env.DB
      .prepare(
        `UPDATE routes SET name = ?, slug = ?, description = ?, protocol = ?, enabled = ?, updated_at = CURRENT_TIMESTAMP WHERE id = ?`,
      )
      .bind(
        requiredString(body.name ?? current.name, "name", 100),
        slug(body.slug ?? current.slug),
        optionalString(body.description ?? current.description, "description", 500),
        protocol,
        booleanValue(body.enabled, Boolean(current.enabled)) ? 1 : 0,
        id,
      ),
    c.env.DB.prepare("DELETE FROM route_targets WHERE route_id = ?").bind(id),
  ];
  targets.forEach((target, position) => {
    statements.push(
      c.env.DB
        .prepare("INSERT INTO route_targets (id, route_id, provider_id, model, position) VALUES (?, ?, ?, ?, ?)")
        .bind(crypto.randomUUID(), id, target.providerId, target.model, position),
    );
  });
  await c.env.DB.batch(statements);
  const route = (await listRoutes(c.env.DB)).find((item) => item.id === id);
  return c.json({ route });
});

adminApi.delete("/routes/:id", async (c) => {
  const id = c.req.param("id");
  const results = await c.env.DB.batch([
    c.env.DB.prepare("DELETE FROM route_targets WHERE route_id = ?").bind(id),
    c.env.DB.prepare("DELETE FROM routes WHERE id = ?").bind(id),
  ]);
  if ((results[1]?.meta.changes ?? 0) === 0) return c.json({ error: { message: "Route not found", code: "not_found" } }, 404);
  return c.json({ ok: true });
});

adminApi.get("/keys", async (c) => {
  const result = await c.env.DB
    .prepare("SELECT id, name, prefix, active, created_at, last_used_at FROM api_keys ORDER BY created_at DESC LIMIT 100")
    .all<{ id: string; name: string; prefix: string; active: number; created_at: string; last_used_at: string | null }>();
  return c.json({
    keys: result.results.map((key) => ({
      id: key.id,
      name: key.name,
      prefix: key.prefix,
      active: Boolean(key.active),
      createdAt: key.created_at,
      lastUsedAt: key.last_used_at,
    })),
  });
});

adminApi.post("/keys", async (c) => {
  const body = await jsonBody(c.req.raw, 16 * 1024);
  const rawKey = `tr_live_${randomToken(32)}`;
  const item = {
    id: crypto.randomUUID(),
    name: requiredString(body.name, "name", 100),
    prefix: `${rawKey.slice(0, 16)}...`,
    active: true,
    createdAt: new Date().toISOString(),
    lastUsedAt: null,
  };
  await c.env.DB
    .prepare("INSERT INTO api_keys (id, name, prefix, key_hash) VALUES (?, ?, ?, ?)")
    .bind(item.id, item.name, item.prefix, await sha256Hex(rawKey))
    .run();
  return c.json({ key: rawKey, item }, 201);
});

adminApi.delete("/keys/:id", async (c) => {
  const result = await c.env.DB.prepare("UPDATE api_keys SET active = 0 WHERE id = ? AND active = 1").bind(c.req.param("id")).run();
  if (result.meta.changes === 0) return c.json({ error: { message: "Active API key not found", code: "not_found" } }, 404);
  return c.json({ ok: true });
});

adminApi.get("/providers/:id/keys", async (c) => {
  const provider = await getProvider(c.env.DB, c.req.param("id"));
  if (!provider) return c.json({ error: { message: "Provider not found", code: "not_found" } }, 404);
  const keys = await listProviderApiKeys(c.env.DB, provider.id);
  return c.json({
    keys: keys.map((key) => ({
      id: key.id,
      enabled: Boolean(key.enabled),
      rpmLimit: key.rpm_limit,
      priority: key.priority,
      requestsCount: key.requests_count,
      windowStart: key.window_start,
      cooldownUntil: key.cooldown_until,
      lastErrorCode: key.last_error_code,
      lastErrorAt: key.last_error_at,
      consecutiveErrors: key.consecutive_errors,
      createdAt: key.created_at,
      baseUrl: key.base_url,
    })),
  });
});

adminApi.post("/providers/:id/keys", async (c) => {
  const provider = await getProvider(c.env.DB, c.req.param("id"));
  if (!provider) return c.json({ error: { message: "Provider not found", code: "not_found" } }, 404);
  const body = await jsonBody(c.req.raw);
  const apiKey = requiredString(body.apiKey, "apiKey", 20_000);
  const rpmLimit = typeof body.rpmLimit === "number" && Number.isInteger(body.rpmLimit) && body.rpmLimit > 0 ? body.rpmLimit : 40;
  const priority = typeof body.priority === "number" && Number.isInteger(body.priority) ? body.priority : 100;
  const baseUrl = body.baseUrl ? upstreamUrl(body.baseUrl) : null;
  await createProviderApiKey(c.env.DB, provider.id, await encryptSecret(apiKey, c.env.ENCRYPTION_KEY), rpmLimit, priority, baseUrl);
  return c.json({ ok: true }, 201);
});

adminApi.put("/providers/:id/keys/:keyId", async (c) => {
  const provider = await getProvider(c.env.DB, c.req.param("id"));
  if (!provider) return c.json({ error: { message: "Provider not found", code: "not_found" } }, 404);
  const body = await jsonBody(c.req.raw);
  const updates: { enabled?: number; rpmLimit?: number; priority?: number; baseUrl?: string | null } = {};
  if (typeof body.enabled === "boolean") updates.enabled = body.enabled ? 1 : 0;
  if (typeof body.rpmLimit === "number" && Number.isInteger(body.rpmLimit) && body.rpmLimit > 0) updates.rpmLimit = body.rpmLimit;
  if (typeof body.priority === "number" && Number.isInteger(body.priority)) updates.priority = body.priority;
  if (body.baseUrl !== undefined) updates.baseUrl = body.baseUrl ? upstreamUrl(body.baseUrl) : null;
  if (Object.keys(updates).length === 0) return c.json({ error: { message: "No valid updates provided", code: "invalid_input" } }, 400);
  await updateProviderApiKey(c.env.DB, c.req.param("keyId"), updates);
  return c.json({ ok: true });
});

adminApi.delete("/providers/:id/keys/:keyId", async (c) => {
  const provider = await getProvider(c.env.DB, c.req.param("id"));
  if (!provider) return c.json({ error: { message: "Provider not found", code: "not_found" } }, 404);
  if (!(await deleteProviderApiKey(c.env.DB, c.req.param("keyId")))) {
    return c.json({ error: { message: "API key not found", code: "not_found" } }, 404);
  }
  return c.json({ ok: true });
});

adminApi.get("/logs", async (c) => {
  const limit = Number(c.req.query("limit") ?? "100");
  const [logs, count] = await Promise.all([
    recentLogs(c.env.DB, Number.isFinite(limit) ? limit : 100),
    c.env.DB.prepare("SELECT COUNT(*) AS count FROM request_logs").first<{ count: number }>(),
  ]);
  return c.json({ logs, total: count?.count ?? 0 });
});
