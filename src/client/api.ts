import type {
  CreatedRouterKey,
  DashboardData,
  LoginResponse,
  ModelTestResult,
  Provider,
  ProviderInput,
  ProviderPreset,
  RequestLog,
  RouteInput,
  RouterKey,
  RouterRoute,
} from "./types";

const TOKEN_KEY = "truehieu.router.session";
const EXPIRY_KEY = "truehieu.router.expiresAt";

export class ApiError extends Error {
  readonly status: number;
  readonly details: unknown;

  constructor(message: string, status: number, details?: unknown) {
    super(message);
    this.name = "ApiError";
    this.status = status;
    this.details = details;
  }
}

function getErrorMessage(payload: unknown, fallback: string): string {
  const translations: Record<string, string> = {
    unauthorized: "Phiên đăng nhập đã hết hạn.",
    invalid_credentials: "Mật khẩu không đúng.",
    rate_limited: "Đăng nhập quá nhiều lần. Vui lòng thử lại sau.",
    auth_not_configured: "Xác thực quản trị chưa được cấu hình.",
    not_found: "Không tìm thấy dữ liệu yêu cầu.",
    provider_in_use: "Hãy gỡ provider khỏi các tuyến fallback trước.",
    conflict: "Slug hoặc khóa này đã tồn tại.",
    invalid_input: "Dữ liệu nhập chưa hợp lệ.",
    internal_error: "Router gặp lỗi nội bộ.",
  };
  if (typeof payload === "string" && payload.trim()) return payload;
  if (payload && typeof payload === "object") {
    const record = payload as Record<string, unknown>;
    if (typeof record.message === "string") return record.message;
    if (typeof record.error === "string") return record.error;
    if (record.error && typeof record.error === "object") {
      const nested = record.error as Record<string, unknown>;
      if (typeof nested.code === "string" && translations[nested.code]) return translations[nested.code];
      if (typeof nested.message === "string") return nested.message;
    }
  }
  return fallback;
}

function unwrap<T>(payload: unknown): T {
  if (payload && typeof payload === "object" && "data" in payload) {
    const record = payload as Record<string, unknown>;
    if (record.data !== undefined) return record.data as T;
  }
  return payload as T;
}

type RequestOptions = Omit<RequestInit, "body"> & {
  body?: unknown;
  auth?: boolean;
};

let unauthorizedHandler: (() => void) | null = null;

export function onUnauthorized(handler: () => void): () => void {
  unauthorizedHandler = handler;
  return () => {
    if (unauthorizedHandler === handler) unauthorizedHandler = null;
  };
}

export function getSessionToken(): string | null {
  const token = sessionStorage.getItem(TOKEN_KEY);
  const expiresAt = sessionStorage.getItem(EXPIRY_KEY);
  if (token && expiresAt && Date.parse(expiresAt) <= Date.now()) {
    clearSession();
    return null;
  }
  return token;
}

export function setSession(session: LoginResponse): void {
  sessionStorage.setItem(TOKEN_KEY, session.token);
  sessionStorage.setItem(EXPIRY_KEY, session.expiresAt);
}

export function clearSession(): void {
  sessionStorage.removeItem(TOKEN_KEY);
  sessionStorage.removeItem(EXPIRY_KEY);
}

async function request<T>(path: string, options: RequestOptions = {}): Promise<T> {
  const { body, auth = true, headers: suppliedHeaders, ...init } = options;
  const headers = new Headers(suppliedHeaders);
  headers.set("Accept", "application/json");
  if (body !== undefined) headers.set("Content-Type", "application/json");

  if (auth) {
    const token = getSessionToken();
    if (token) headers.set("Authorization", `Bearer ${token}`);
  }

  let response: Response;
  try {
    response = await fetch(path, {
      ...init,
      headers,
      body: body === undefined ? undefined : JSON.stringify(body),
    });
  } catch (error) {
    throw new ApiError(
      error instanceof Error ? `Không thể kết nối: ${error.message}` : "Không thể kết nối máy chủ.",
      0,
      error,
    );
  }

  const contentType = response.headers.get("content-type") ?? "";
  let payload: unknown = null;
  if (response.status !== 204) {
    try {
      payload = contentType.includes("application/json") ? await response.json() : await response.text();
    } catch {
      payload = null;
    }
  }

  if (!response.ok) {
    if (response.status === 401 && auth) {
      clearSession();
      unauthorizedHandler?.();
    }
    throw new ApiError(
      getErrorMessage(payload, `Yêu cầu thất bại (${response.status}).`),
      response.status,
      payload,
    );
  }

  return unwrap<T>(payload);
}

export const api = {
  login: (password: string) => request<LoginResponse>("/api/auth/login", { method: "POST", body: { password }, auth: false }),
  me: () => request<unknown>("/api/auth/me"),
  logout: () => request<void>("/api/auth/logout", { method: "POST" }),
  dashboard: () => request<DashboardData>("/api/dashboard"),
  providers: async () => {
    const result = await request<Provider[] | { providers: Provider[] }>("/api/providers");
    return Array.isArray(result) ? result : result.providers ?? [];
  },
  createProvider: async (input: ProviderInput) => {
    const result = await request<Provider | { provider: Provider }>("/api/providers", { method: "POST", body: input });
    return "provider" in result ? result.provider : result;
  },
  updateProvider: async (id: string, input: Partial<ProviderInput>) => {
    const result = await request<Provider | { provider: Provider }>(`/api/providers/${encodeURIComponent(id)}`, { method: "PUT", body: input });
    return "provider" in result ? result.provider : result;
  },
  deleteProvider: (id: string) => request<void>(`/api/providers/${encodeURIComponent(id)}`, { method: "DELETE" }),
  testProvider: (id: string) => request<{ ok: boolean; message: string; models?: string[]; discoveredCount?: number }>(`/api/providers/${encodeURIComponent(id)}/test`, { method: "POST" }),
  testProviderModel: (id: string, model: string, prompt: string) => request<ModelTestResult>(`/api/providers/${encodeURIComponent(id)}/models/test`, {
    method: "POST",
    body: { model, prompt },
  }),
  providerModels: async (id: string) => {
    const result = await request<{ models: string[]; syncedAt?: string | null }>(`/api/providers/${encodeURIComponent(id)}/models`);
    return result.models ?? [];
  },
  updateProviderModels: async (id: string, models: string[]) => {
    const result = await request<{ models: string[] }>(`/api/providers/${encodeURIComponent(id)}/models`, { method: "PUT", body: { models } });
    return result.models ?? [];
  },
  presets: async () => {
    const result = await request<ProviderPreset[] | { presets: ProviderPreset[] }>("/api/presets");
    return Array.isArray(result) ? result : result.presets ?? [];
  },
  routes: async () => {
    const result = await request<RouterRoute[] | { routes: RouterRoute[] }>("/api/routes");
    return Array.isArray(result) ? result : result.routes ?? [];
  },
  createRoute: async (input: RouteInput) => {
    const result = await request<RouterRoute | { route: RouterRoute }>("/api/routes", { method: "POST", body: input });
    return "route" in result ? result.route : result;
  },
  updateRoute: async (id: string, input: Partial<RouteInput>) => {
    const result = await request<RouterRoute | { route: RouterRoute }>(`/api/routes/${encodeURIComponent(id)}`, { method: "PUT", body: input });
    return "route" in result ? result.route : result;
  },
  deleteRoute: (id: string) => request<void>(`/api/routes/${encodeURIComponent(id)}`, { method: "DELETE" }),
  keys: async () => {
    const result = await request<RouterKey[] | { keys: RouterKey[] }>("/api/keys");
    return Array.isArray(result) ? result : result.keys ?? [];
  },
  createKey: async (name: string) => {
    const result = await request<CreatedRouterKey | { key: string; item: RouterKey }>("/api/keys", { method: "POST", body: { name } });
    return "item" in result ? { ...result.item, key: result.key } : result;
  },
  deleteKey: (id: string) => request<void>(`/api/keys/${encodeURIComponent(id)}`, { method: "DELETE" }),
  providerApiKeys: async (id: string) => {
    const result = await request<{ keys: import("./types").ProviderApiKey[] }>(`/api/providers/${encodeURIComponent(id)}/keys`);
    return result.keys ?? [];
  },
  createProviderApiKey: async (id: string, apiKey: string, rpmLimit?: number, priority?: number, baseUrl?: string | null) => {
    await request<void>(`/api/providers/${encodeURIComponent(id)}/keys`, { method: "POST", body: { apiKey, rpmLimit, priority, baseUrl } });
  },
  updateProviderApiKey: async (providerId: string, keyId: string, updates: { enabled?: boolean; rpmLimit?: number; priority?: number; baseUrl?: string | null }) => {
    await request<void>(`/api/providers/${encodeURIComponent(providerId)}/keys/${encodeURIComponent(keyId)}`, { method: "PUT", body: updates });
  },
  deleteProviderApiKey: async (providerId: string, keyId: string) => {
    await request<void>(`/api/providers/${encodeURIComponent(providerId)}/keys/${encodeURIComponent(keyId)}`, { method: "DELETE" });
  },
  logs: async (limit = 100) => {
    const result = await request<RequestLog[] | { logs: RequestLog[]; total?: number }>(`/api/logs?limit=${encodeURIComponent(String(limit))}`);
    return Array.isArray(result) ? result : result.logs ?? [];
  },
};

export function errorMessage(error: unknown): string {
  if (error instanceof ApiError || error instanceof Error) return error.message;
  return "Đã xảy ra lỗi không xác định.";
}
