export interface Env {
  DB: D1Database;
  ASSETS: Fetcher;
  ADMIN_PASSWORD_HASH: string;
  SESSION_SECRET: string;
  ENCRYPTION_KEY: string;
}

export interface ProviderRow {
  id: string;
  name: string;
  slug: string;
  preset: string;
  base_url: string;
  api_key_enc: string;
  auth_style: AuthStyle;
  enabled: number;
  last_test_status: string;
  last_test_message: string | null;
  last_test_at: string | null;
  cooldown_until: string | null;
  models_synced_at: string | null;
  created_at: string;
  updated_at: string;
}

export interface RouteRow {
  id: string;
  name: string;
  slug: string;
  description: string;
  protocol: "chat" | "responses" | "messages" | "embeddings";
  enabled: number;
  created_at: string;
  updated_at: string;
}

export interface RouteTargetRow {
  id: string;
  route_id: string;
  provider_id: string;
  provider_name: string;
  provider_slug: string;
  provider_preset: string;
  base_url: string;
  api_key_enc: string;
  auth_style: AuthStyle;
  provider_enabled: number;
  cooldown_until: string | null;
  model: string;
  position: number;
}

export type AuthStyle = "bearer" | "x-api-key" | "query";

export interface SessionPayload {
  role: "admin";
  iat: number;
  exp: number;
  nonce: string;
}

export interface ProviderApiKeyRow {
  id: string;
  provider_id: string;
  api_key_enc: string;
  enabled: number;
  rpm_limit: number;
  requests_count: number;
  window_start: string;
  cooldown_until: string | null;
  last_error_code: string | null;
  last_error_at: string | null;
  priority: number;
  consecutive_errors: number;
  base_url: string | null;
  created_at: string;
  updated_at: string;
}

export interface Usage {
  promptTokens: number;
  completionTokens: number;
}

export interface RequestLogInput extends Usage {
  id: string;
  requestId: string;
  routeSlug: string;
  providerId?: string;
  providerName?: string;
  model?: string;
  status: number;
  fallbackIndex: number;
  latencyMs: number;
  errorCode?: string;
}

export interface RouterVariables {
  admin: SessionPayload;
  apiKeyId: string;
  requestId: string;
}

export type AppBindings = {
  Bindings: Env;
  Variables: RouterVariables;
};
