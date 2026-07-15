export type AuthStyle = "bearer" | "x-api-key" | "query";
export type RouteProtocol = "chat" | "responses" | "messages" | "embeddings";

export interface LoginResponse {
  token: string;
  expiresAt: string;
}

export interface DashboardSummary {
  requests24h: number;
  successRate: number;
  tokens24h: number;
  activeProviders: number;
  activeRoutes: number;
}

export interface HourlyPoint {
  hour?: string;
  timestamp?: string;
  requests?: number;
  total?: number;
  successes?: number;
  failures?: number;
  tokens?: number;
}

export interface ProviderHealth {
  id?: string;
  providerId?: string;
  name?: string;
  providerName?: string;
  status?: string;
  lastTestStatus?: string | null;
  latencyMs?: number | null;
  successRate?: number | null;
  lastTestAt?: string | null;
}

export interface DashboardData {
  summary: DashboardSummary;
  hourly: HourlyPoint[];
  providerHealth: ProviderHealth[];
  recentLogs: RequestLog[];
}

export interface Provider {
  id: string;
  name: string;
  slug: string;
  preset: string | null;
  baseUrl: string;
  authStyle: AuthStyle;
  enabled: boolean;
  hasApiKey: boolean;
  lastTestStatus: string | null;
  lastTestMessage: string | null;
  lastTestAt: string | null;
  cooldownUntil: string | null;
  modelsSyncedAt: string | null;
  models: string[];
  logo: string | null;
  brandColor: string;
  apiFormat: string;
  protocols: RouteProtocol[];
}

export interface ProviderInput {
  name: string;
  slug: string;
  preset: string;
  baseUrl: string;
  authStyle: AuthStyle;
  enabled: boolean;
  apiKey?: string;
  models?: string[] | Array<{ value: string; baseUrl?: string }>;
}

export interface ProviderPreset {
  id: string;
  name: string;
  baseUrl: string;
  authStyle: AuthStyle;
  description: string;
  logo: string | null;
  brandColor: string;
  apiFormat: string;
  suggestedModels: string[];
  protocols?: RouteProtocol[];
}

export interface ModelTestResult {
  ok: boolean;
  model: string;
  providerName: string;
  protocol: RouteProtocol;
  status: number | null;
  latencyMs: number;
  response: string;
  message: string;
}

export interface RouteTarget {
  id?: string;
  providerId: string;
  providerName?: string;
  model: string;
  position: number;
}

export interface RouterRoute {
  id: string;
  name: string;
  slug: string;
  description: string;
  enabled: boolean;
  protocol: RouteProtocol;
  targets: RouteTarget[];
}

export interface RouteInput {
  name: string;
  slug: string;
  description: string;
  enabled: boolean;
  protocol: RouteProtocol;
  targets: Array<Pick<RouteTarget, "providerId" | "model" | "position">>;
}

export interface RouterKey {
  id: string;
  name: string;
  prefix: string;
  active: boolean;
  createdAt: string;
  lastUsedAt: string | null;
}

export interface CreatedRouterKey extends RouterKey {
  key: string;
}

export interface ProviderApiKey {
  id: string;
  enabled: boolean;
  rpmLimit: number;
  priority: number;
  requestsCount: number;
  windowStart: string;
  cooldownUntil: string | null;
  lastErrorCode: string | null;
  lastErrorAt: string | null;
  consecutiveErrors: number;
  createdAt: string;
  baseUrl: string | null;
}

export interface RequestLog {
  id: string;
  requestId: string;
  routeSlug: string;
  providerName: string | null;
  model: string;
  status: number;
  fallbackIndex: number;
  latencyMs: number;
  promptTokens: number;
  completionTokens: number;
  errorCode: string | null;
  createdAt: string;
}

export type ViewId = "overview" | "providers" | "routes" | "keys" | "logs";
