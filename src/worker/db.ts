import type { D1Result } from "@cloudflare/workers-types";
import type { ProviderApiKeyRow, ProviderRow, RequestLogInput, RouteRow, RouteTargetRow } from "./types";
import { getPreset } from "./presets";

export interface ProviderModelRow {
  id: string;
  provider_id: string;
  model_id: string;
  source: "suggested" | "discovered" | "manual";
  enabled: number;
  base_url: string | null;
  created_at: string;
  updated_at: string;
}

export function providerView(row: ProviderRow, models: ProviderModelRow[] = []) {
  const preset = getPreset(row.preset);
  const modelList = models.filter((model) => model.enabled);
  const modelIds = modelList.map((model) => model.model_id);
  const modelMap = new Map<string, string | null>();
  modelList.forEach((model) => modelMap.set(model.model_id, model.base_url));
  return {
    id: row.id,
    name: row.name,
    slug: row.slug,
    preset: row.preset,
    baseUrl: row.base_url,
    authStyle: row.auth_style,
    enabled: Boolean(row.enabled),
    hasApiKey: Boolean(row.api_key_enc),
    lastTestStatus: row.last_test_status,
    lastTestMessage: row.last_test_message,
    lastTestAt: row.last_test_at,
    cooldownUntil: row.cooldown_until,
    modelsSyncedAt: row.models_synced_at,
    models: modelIds,
    modelBaseUrls: modelMap,
    logo: preset.logo,
    brandColor: preset.brandColor,
    apiFormat: preset.apiFormat,
    protocols: preset.protocols,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

export async function listProviderModels(db: D1Database, providerId?: string): Promise<ProviderModelRow[]> {
  const statement = providerId
    ? db.prepare("SELECT * FROM provider_models WHERE provider_id = ? ORDER BY enabled DESC, model_id COLLATE NOCASE").bind(providerId)
    : db.prepare("SELECT * FROM provider_models ORDER BY provider_id, enabled DESC, model_id COLLATE NOCASE");
  const result = await statement.all<ProviderModelRow>();
  return result.results;
}

export function providerModelStatements(
  db: D1Database,
  providerId: string,
  models: string[] | Array<{ value: string; baseUrl?: string }>,
  source: ProviderModelRow["source"],
): D1PreparedStatement[] {
  return models.map((model) => {
    const entry = typeof model === "string" ? { value: model, baseUrl: undefined } : model;
    return db
      .prepare(
        `INSERT INTO provider_models (id, provider_id, model_id, source, enabled, base_url)
         VALUES (?, ?, ?, ?, 1, ?)
         ON CONFLICT(provider_id, model_id) DO UPDATE SET enabled = 1, updated_at = CURRENT_TIMESTAMP, base_url = excluded.base_url`,
      )
      .bind(crypto.randomUUID(), providerId, entry.value, source, entry.baseUrl ?? null);
  });
}

export function replaceProviderModelStatements(db: D1Database, providerId: string, models: string[] | Array<{ value: string; baseUrl?: string }>): D1PreparedStatement[] {
  const entries = models.map((model) => typeof model === "string" ? { value: model, baseUrl: undefined } : model);
  const removeMissing = entries.length
    ? db
      .prepare(`DELETE FROM provider_models WHERE provider_id = ? AND model_id NOT IN (${entries.map(() => "?").join(", ")})`)
      .bind(providerId, ...entries.map((e) => e.value))
    : db.prepare("DELETE FROM provider_models WHERE provider_id = ?").bind(providerId);
  return [removeMissing, ...providerModelStatements(db, providerId, entries, "manual")];
}

export async function replaceProviderModels(db: D1Database, providerId: string, models: string[]): Promise<void> {
  await db.batch(replaceProviderModelStatements(db, providerId, models));
}

export async function syncDiscoveredProviderModels(db: D1Database, providerId: string, models: string[]): Promise<void> {
  await db.batch([
    db.prepare("DELETE FROM provider_models WHERE provider_id = ? AND source = 'discovered'").bind(providerId),
    ...providerModelStatements(db, providerId, models, "discovered"),
    db.prepare("UPDATE providers SET models_synced_at = CURRENT_TIMESTAMP WHERE id = ?").bind(providerId),
  ]);
}

export async function listProviders(db: D1Database): Promise<ProviderRow[]> {
  const result = await db.prepare("SELECT * FROM providers ORDER BY enabled DESC, name COLLATE NOCASE").all<ProviderRow>();
  return result.results;
}

export async function getProvider(db: D1Database, id: string): Promise<ProviderRow | null> {
  return (await db.prepare("SELECT * FROM providers WHERE id = ?").bind(id).first<ProviderRow>()) ?? null;
}

export async function getModelBaseUrl(db: D1Database, providerId: string, modelId: string): Promise<string | null> {
  return (await db.prepare("SELECT base_url FROM provider_models WHERE provider_id = ? AND model_id = ?").bind(providerId, modelId).first<{ base_url: string | null }>())?.base_url ?? null;
}

export async function deleteProvider(db: D1Database, id: string): Promise<boolean> {
  const result = await db.prepare("DELETE FROM providers WHERE id = ?").bind(id).run();
  return result.meta.changes > 0;
}

export async function listRoutes(db: D1Database) {
  const [routesResult, targetsResult] = await Promise.all([
    db.prepare("SELECT * FROM routes ORDER BY enabled DESC, name COLLATE NOCASE").all<RouteRow>(),
    db.prepare(
      `SELECT rt.id, rt.route_id, rt.provider_id, rt.model, rt.position,
              p.name AS provider_name
       FROM route_targets rt
       JOIN providers p ON p.id = rt.provider_id
       ORDER BY rt.route_id, rt.position`,
    ).all<{ id: string; route_id: string; provider_id: string; provider_name: string; model: string; position: number }>(),
  ]);
  const targetsByRoute = new Map<string, Array<Record<string, unknown>>>();
  for (const target of targetsResult.results) {
    const values = targetsByRoute.get(target.route_id) ?? [];
    values.push({
      id: target.id,
      providerId: target.provider_id,
      providerName: target.provider_name,
      model: target.model,
      position: target.position,
    });
    targetsByRoute.set(target.route_id, values);
  }
  return routesResult.results.map((route) => ({
    id: route.id,
    name: route.name,
    slug: route.slug,
    description: route.description,
    protocol: route.protocol,
    enabled: Boolean(route.enabled),
    createdAt: route.created_at,
    updatedAt: route.updated_at,
    targets: targetsByRoute.get(route.id) ?? [],
  }));
}

export async function getRoute(db: D1Database, id: string): Promise<RouteRow | null> {
  return (await db.prepare("SELECT * FROM routes WHERE id = ?").bind(id).first<RouteRow>()) ?? null;
}

export async function saveRouteTargets(
  db: D1Database,
  routeId: string,
  targets: Array<{ providerId: string; model: string }>,
): Promise<D1Result[]> {
  const statements = [db.prepare("DELETE FROM route_targets WHERE route_id = ?").bind(routeId)];
  targets.forEach((target, index) => {
    statements.push(
      db
        .prepare("INSERT INTO route_targets (id, route_id, provider_id, model, position) VALUES (?, ?, ?, ?, ?)")
        .bind(crypto.randomUUID(), routeId, target.providerId, target.model, index),
    );
  });
  return db.batch(statements);
}

export async function resolveTargets(
  db: D1Database,
  model: string,
): Promise<{ routeSlug: string; routeProtocol: RouteRow["protocol"] | null; targets: RouteTargetRow[] }> {
  const route = await db
    .prepare("SELECT id, slug, protocol FROM routes WHERE slug = ? AND enabled = 1")
    .bind(model)
    .first<{ id: string; slug: string; protocol: RouteRow["protocol"] }>();
  if (route) {
    const result = await db
      .prepare(
        `SELECT rt.id, rt.route_id, rt.provider_id, rt.model, rt.position,
                p.name AS provider_name, p.slug AS provider_slug, p.preset AS provider_preset,
                p.base_url, p.api_key_enc, p.auth_style, p.enabled AS provider_enabled,
                p.cooldown_until
         FROM route_targets rt
         JOIN providers p ON p.id = rt.provider_id
         WHERE rt.route_id = ? AND p.enabled = 1
         ORDER BY rt.position`,
      )
      .bind(route.id)
      .all<RouteTargetRow>();
    return { routeSlug: route.slug, routeProtocol: route.protocol, targets: result.results };
  }

  const catalogResult = await db
    .prepare(
      `SELECT pm.id, p.id AS route_id, p.id AS provider_id,
              p.name AS provider_name, p.slug AS provider_slug, p.preset AS provider_preset,
              p.base_url, p.api_key_enc, p.auth_style,
              p.enabled AS provider_enabled, p.cooldown_until,
              pm.model_id AS model
       FROM provider_models pm
       JOIN providers p ON p.id = pm.provider_id
       WHERE pm.model_id = ? AND pm.enabled = 1 AND p.enabled = 1
       ORDER BY p.slug COLLATE NOCASE, p.slug, p.id`,
    )
    .bind(model)
    .all<Omit<RouteTargetRow, "position">>();
  if (catalogResult.results.length) {
    return {
      routeSlug: model,
      routeProtocol: null,
      targets: catalogResult.results.map((target, position) => ({ ...target, position })),
    };
  }

  const separator = model.indexOf("/");
  if (separator > 0 && separator < model.length - 1) {
    const providerSlug = model.slice(0, separator);
    const provider = await db
      .prepare(
        `SELECT id AS provider_id, id AS route_id, name AS provider_name, slug AS provider_slug,
                preset AS provider_preset, base_url, api_key_enc, auth_style,
                enabled AS provider_enabled, cooldown_until
         FROM providers WHERE slug = ? AND enabled = 1`,
      )
      .bind(providerSlug)
      .first<Omit<RouteTargetRow, "id" | "model" | "position"> & { provider_id: string; route_id: string }>();
    if (provider) {
      // Preserve the full model id (e.g. openai/gpt-oss-120b) so upstream
      // receives the exact catalog name, not the suffix after the first slash.
      return {
        routeSlug: model,
        routeProtocol: null,
        targets: [{ ...provider, id: provider.provider_id, model, position: 0 }],
      };
    }
  }
  return { routeSlug: model, routeProtocol: null, targets: [] };
}

export async function listModelEntries(db: D1Database) {
  const [routes, catalog] = await Promise.all([
    db
      .prepare("SELECT slug, name, created_at FROM routes WHERE enabled = 1 ORDER BY slug COLLATE NOCASE, slug")
      .all<{ slug: string; name: string; created_at: string }>(),
    db
      .prepare(
        `SELECT pm.model_id, pm.created_at, p.slug AS provider_slug, p.name AS provider_name
         FROM provider_models pm
         JOIN providers p ON p.id = pm.provider_id
         WHERE pm.enabled = 1 AND p.enabled = 1
         ORDER BY pm.model_id COLLATE NOCASE, pm.model_id,
                  p.slug COLLATE NOCASE, p.slug, pm.id`,
      )
      .all<{ model_id: string; created_at: string; provider_slug: string; provider_name: string }>(),
  ]);

  const entries = new Map<string, {
    id: string;
    object: "model";
    created: number;
    owned_by: string;
    name: string;
    type: "route" | "provider_model";
  }>();
  for (const route of routes.results) {
    entries.set(route.slug, {
      id: route.slug,
      object: "model",
      created: Math.floor(new Date(route.created_at).getTime() / 1000),
      owned_by: "truehieu-router",
      name: route.name,
      type: "route",
    });
  }
  for (const model of catalog.results) {
    if (entries.has(model.model_id)) continue;
    entries.set(model.model_id, {
      id: model.model_id,
      object: "model",
      created: Math.floor(new Date(model.created_at).getTime() / 1000),
      owned_by: model.provider_slug,
      name: model.model_id,
      type: "provider_model",
    });
  }
  return [...entries.values()];
}

export async function getApiKeyByHash(db: D1Database, hash: string) {
  return (
    (await db
      .prepare("SELECT id, name FROM api_keys WHERE key_hash = ? AND active = 1")
      .bind(hash)
      .first<{ id: string; name: string }>()) ?? null
  );
}

export async function touchApiKey(db: D1Database, id: string): Promise<void> {
  await db.prepare("UPDATE api_keys SET last_used_at = CURRENT_TIMESTAMP WHERE id = ?").bind(id).run();
}

export async function logRequest(db: D1Database, input: RequestLogInput): Promise<void> {
  await db
    .prepare(
      `INSERT INTO request_logs
       (id, request_id, route_slug, provider_id, provider_name, model, status, fallback_index,
        latency_ms, prompt_tokens, completion_tokens, error_code)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    )
    .bind(
      input.id,
      input.requestId,
      input.routeSlug,
      input.providerId ?? null,
      input.providerName ?? null,
      input.model ?? null,
      input.status,
      input.fallbackIndex,
      input.latencyMs,
      input.promptTokens,
      input.completionTokens,
      input.errorCode ?? null,
    )
    .run();
}

export async function setCooldown(db: D1Database, providerId: string, seconds: number): Promise<void> {
  await db
    .prepare("UPDATE providers SET cooldown_until = datetime('now', ?), updated_at = CURRENT_TIMESTAMP WHERE id = ?")
    .bind(`+${seconds} seconds`, providerId)
    .run();
}

export async function clearCooldown(db: D1Database, providerId: string): Promise<void> {
  await db.prepare("UPDATE providers SET cooldown_until = NULL WHERE id = ?").bind(providerId).run();
}

export async function recentLogs(db: D1Database, limit = 100) {
  const result = await db
    .prepare(
      `SELECT id, request_id, route_slug, provider_name, model, status, fallback_index,
              latency_ms, prompt_tokens, completion_tokens, error_code, created_at
       FROM request_logs ORDER BY created_at DESC LIMIT ?`,
    )
    .bind(Math.min(Math.max(limit, 1), 250))
    .all<{
      id: string;
      request_id: string;
      route_slug: string;
      provider_name: string | null;
      model: string | null;
      status: number;
      fallback_index: number;
      latency_ms: number;
      prompt_tokens: number;
      completion_tokens: number;
      error_code: string | null;
      created_at: string;
    }>();
  return result.results.map((row) => ({
    id: row.id,
    requestId: row.request_id,
    routeSlug: row.route_slug,
    providerName: row.provider_name,
    model: row.model,
    status: row.status,
    fallbackIndex: row.fallback_index,
    latencyMs: row.latency_ms,
    promptTokens: row.prompt_tokens,
    completionTokens: row.completion_tokens,
    errorCode: row.error_code,
    createdAt: row.created_at,
  }));
}

export async function dashboardData(db: D1Database) {
  const [summary, hourly, health, logs] = await Promise.all([
    db
      .prepare(
        `SELECT
           (SELECT COUNT(*) FROM request_logs WHERE created_at >= datetime('now', '-24 hours')) AS requests_24h,
           (SELECT COUNT(*) FROM request_logs WHERE created_at >= datetime('now', '-24 hours') AND status BETWEEN 200 AND 299) AS success_24h,
           (SELECT COALESCE(SUM(prompt_tokens + completion_tokens), 0) FROM request_logs WHERE created_at >= datetime('now', '-24 hours')) AS tokens_24h,
           (SELECT COUNT(*) FROM providers WHERE enabled = 1) AS active_providers,
           (SELECT COUNT(*) FROM routes WHERE enabled = 1) AS active_routes`,
      )
      .first<{ requests_24h: number; success_24h: number; tokens_24h: number; active_providers: number; active_routes: number }>(),
    db
      .prepare(
        `SELECT strftime('%Y-%m-%dT%H:00:00Z', created_at) AS hour,
                COUNT(*) AS requests,
                SUM(CASE WHEN status < 200 OR status >= 300 THEN 1 ELSE 0 END) AS errors
         FROM request_logs
         WHERE created_at >= datetime('now', '-24 hours')
         GROUP BY hour ORDER BY hour`,
      )
      .all<{ hour: string; requests: number; errors: number }>(),
    db
      .prepare(
        `SELECT id, name, slug, enabled, last_test_status, last_test_message, last_test_at, cooldown_until
         FROM providers ORDER BY enabled DESC, name COLLATE NOCASE`,
      )
      .all<{
        id: string;
        name: string;
        slug: string;
        enabled: number;
        last_test_status: string;
        last_test_message: string | null;
        last_test_at: string | null;
        cooldown_until: string | null;
      }>(),
    recentLogs(db, 10),
  ]);
  const requestCount = summary?.requests_24h ?? 0;
  return {
    summary: {
      requests24h: requestCount,
      successRate: requestCount ? Math.round(((summary?.success_24h ?? 0) / requestCount) * 1000) / 10 : 100,
      tokens24h: summary?.tokens_24h ?? 0,
      activeProviders: summary?.active_providers ?? 0,
      activeRoutes: summary?.active_routes ?? 0,
    },
    hourly: hourly.results,
    providerHealth: health.results.map((row) => ({
      id: row.id,
      name: row.name,
      slug: row.slug,
      enabled: Boolean(row.enabled),
      lastTestStatus: row.last_test_status,
      lastTestMessage: row.last_test_message,
      lastTestAt: row.last_test_at,
      cooldownUntil: row.cooldown_until,
    })),
    recentLogs: logs,
  };
}

export async function cleanupOldData(db: D1Database): Promise<void> {
  await db.batch([
    db.prepare("DELETE FROM request_logs WHERE created_at < datetime('now', '-30 days')"),
    db.prepare("DELETE FROM auth_attempts WHERE created_at < datetime('now', '-1 day')"),
  ]);
}

export async function listProviderApiKeys(db: D1Database, providerId: string): Promise<ProviderApiKeyRow[]> {
  const result = await db
    .prepare("SELECT * FROM provider_api_keys WHERE provider_id = ? ORDER BY priority ASC, created_at")
    .bind(providerId)
    .all<ProviderApiKeyRow>();
  return result.results;
}

export async function getProviderApiKey(db: D1Database, id: string): Promise<ProviderApiKeyRow | null> {
  return (await db.prepare("SELECT * FROM provider_api_keys WHERE id = ?").bind(id).first<ProviderApiKeyRow>()) ?? null;
}

export async function createProviderApiKey(
  db: D1Database,
  providerId: string,
  apiKeyEnc: string,
  rpmLimit = 40,
  priority = 100,
  baseUrl: string | null = null,
): Promise<void> {
  await db
    .prepare(
      `INSERT INTO provider_api_keys (id, provider_id, api_key_enc, rpm_limit, enabled, priority, base_url)
       VALUES (?, ?, ?, ?, 1, ?, ?)`,
    )
    .bind(crypto.randomUUID(), providerId, apiKeyEnc, rpmLimit, priority, baseUrl)
    .run();
}

export async function updateProviderApiKey(
  db: D1Database,
  id: string,
  updates: { enabled?: number; rpmLimit?: number; priority?: number; baseUrl?: string | null },
): Promise<void> {
  const sets: string[] = [];
  const values: unknown[] = [];

  if (updates.enabled !== undefined) {
    sets.push("enabled = ?");
    values.push(updates.enabled);
  }
  if (updates.rpmLimit !== undefined) {
    sets.push("rpm_limit = ?");
    values.push(updates.rpmLimit);
  }
  if (updates.priority !== undefined) {
    sets.push("priority = ?");
    values.push(updates.priority);
  }
  if (updates.baseUrl !== undefined) {
    sets.push("base_url = ?");
    values.push(updates.baseUrl);
  }

  if (sets.length === 0) return;

  values.push(id);
  await db
    .prepare(`UPDATE provider_api_keys SET ${sets.join(", ")}, updated_at = CURRENT_TIMESTAMP WHERE id = ?`)
    .bind(...values)
    .run();
}

export async function deleteProviderApiKey(db: D1Database, id: string): Promise<boolean> {
  const result = await db.prepare("DELETE FROM provider_api_keys WHERE id = ?").bind(id).run();
  return result.meta.changes > 0;
}

export async function selectAvailableApiKey(
  db: D1Database,
  providerId: string,
): Promise<ProviderApiKeyRow | null> {
  const now = new Date().toISOString();

  // Reset rate limit windows that have expired
  await db
    .prepare(
      `UPDATE provider_api_keys
       SET requests_count = 0, window_start = ?
       WHERE provider_id = ? AND enabled = 1
       AND datetime(window_start, '+1 minute') <= datetime(?)`,
    )
    .bind(now, providerId, now)
    .run();

  // Select the best available API key:
  // - enabled = 1
  // - not in cooldown (cooldown_until is null or in the past)
  // - requests_count < rpm_limit
  // Order by: priority ASC, consecutive_errors ASC, requests_count ASC, window_start ASC
  const result = await db
    .prepare(
      `SELECT * FROM provider_api_keys
       WHERE provider_id = ? AND enabled = 1
         AND (cooldown_until IS NULL OR datetime(cooldown_until) <= datetime(?))
         AND requests_count < rpm_limit
       ORDER BY priority ASC, consecutive_errors ASC, requests_count ASC, window_start ASC
       LIMIT 1`,
    )
    .bind(providerId, now)
    .first<ProviderApiKeyRow>();

  return result ?? null;
}

export async function incrementKeyRequestCount(db: D1Database, keyId: string): Promise<void> {
  await db
    .prepare(
      `UPDATE provider_api_keys
       SET requests_count = requests_count + 1, updated_at = CURRENT_TIMESTAMP
       WHERE id = ?`,
    )
    .bind(keyId)
    .run();
}

export async function recordKeyError(
  db: D1Database,
  keyId: string,
  errorCode: string,
  status: number,
): Promise<void> {
  const now = new Date().toISOString();
  let cooldownSeconds = 0;
  if (status === 401 || status === 403) cooldownSeconds = 5 * 60;
  else if (status === 429) cooldownSeconds = 90;
  else if (status >= 500) cooldownSeconds = 30;

  const updates = [
    "consecutive_errors = consecutive_errors + 1",
    "last_error_code = ?",
    "last_error_at = ?",
    "updated_at = CURRENT_TIMESTAMP",
  ];
  const values: unknown[] = [errorCode, now];

  if (cooldownSeconds > 0) {
    updates.push(`cooldown_until = datetime(?, '+${cooldownSeconds} seconds')`);
    values.push(now);
  }

  values.push(keyId);

  await db
    .prepare(`UPDATE provider_api_keys SET ${updates.join(", ")} WHERE id = ?`)
    .bind(...values)
    .run();
}

export async function recordKeySuccess(db: D1Database, keyId: string): Promise<void> {
  await db
    .prepare(
      `UPDATE provider_api_keys
       SET consecutive_errors = 0, cooldown_until = NULL, last_error_code = NULL, updated_at = CURRENT_TIMESTAMP
       WHERE id = ?`,
    )
    .bind(keyId)
    .run();
}
