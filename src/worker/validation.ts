import type { AuthStyle } from "./types";

const SLUG_PATTERN = /^[a-z0-9](?:[a-z0-9._-]{0,62}[a-z0-9])?$/;
const PRIVATE_IPV4 = /^(?:10\.|127\.|169\.254\.|192\.168\.|0\.|172\.(?:1[6-9]|2\d|3[01])\.)/;

function isBlockedIp(hostname: string): boolean {
  if (hostname.includes(":")) return true;
  const parts = hostname.split(".");
  if (parts.length !== 4 || parts.some((part) => !/^\d{1,3}$/.test(part) || Number(part) > 255)) return false;
  const [first, second] = parts.map(Number);
  return (
    PRIVATE_IPV4.test(hostname) ||
    first >= 224 ||
    (first === 100 && second >= 64 && second <= 127) ||
    (first === 192 && second === 0) ||
    (first === 198 && (second === 18 || second === 19))
  );
}

export class InputError extends Error {
  constructor(message: string, public readonly field?: string) {
    super(message);
    this.name = "InputError";
  }
}

export function requiredString(value: unknown, field: string, maxLength = 200): string {
  if (typeof value !== "string" || !value.trim()) throw new InputError(`${field} is required`, field);
  const normalized = value.trim();
  if (normalized.length > maxLength) throw new InputError(`${field} is too long`, field);
  return normalized;
}

export function optionalString(value: unknown, field: string, maxLength = 500): string {
  if (value == null) return "";
  if (typeof value !== "string") throw new InputError(`${field} must be a string`, field);
  const normalized = value.trim();
  if (normalized.length > maxLength) throw new InputError(`${field} is too long`, field);
  return normalized;
}

export function slug(value: unknown, field = "slug"): string {
  const normalized = requiredString(value, field, 64).toLowerCase();
  if (!SLUG_PATTERN.test(normalized)) {
    throw new InputError(`${field} may only contain letters, numbers, dot, dash and underscore`, field);
  }
  return normalized;
}

export function booleanValue(value: unknown, defaultValue = true): boolean {
  return typeof value === "boolean" ? value : defaultValue;
}

export function authStyle(value: unknown): AuthStyle {
  if (value === "bearer" || value === "x-api-key" || value === "query") return value;
  throw new InputError("authStyle is invalid", "authStyle");
}

export function upstreamUrl(value: unknown): string {
  const raw = requiredString(value, "baseUrl", 500).replace(/\/+$/, "");
  let parsed: URL;
  try {
    parsed = new URL(raw);
  } catch {
    throw new InputError("baseUrl must be a valid URL", "baseUrl");
  }
  if (parsed.protocol !== "https:") throw new InputError("baseUrl must use HTTPS", "baseUrl");
  if (parsed.username || parsed.password) throw new InputError("baseUrl cannot contain credentials", "baseUrl");
  const hostname = parsed.hostname.toLowerCase().replace(/^\[|\]$/g, "");
  if (
    hostname === "localhost" ||
    hostname === "::1" ||
    hostname.endsWith(".localhost") ||
    hostname.endsWith(".local") ||
    hostname.endsWith(".internal") ||
    isBlockedIp(hostname)
  ) {
    throw new InputError("baseUrl cannot target a private network", "baseUrl");
  }
  parsed.hash = "";
  parsed.search = "";
  return parsed.toString().replace(/\/$/, "");
}

export async function jsonBody(request: Request, maxBytes = 2 * 1024 * 1024): Promise<Record<string, unknown>> {
  const contentLength = Number(request.headers.get("content-length") ?? "0");
  if (contentLength > maxBytes) throw new InputError("Request body is too large");
  let value: unknown;
  try {
    value = await request.json();
  } catch {
    throw new InputError("Request body must be valid JSON");
  }
  if (!value || typeof value !== "object" || Array.isArray(value)) throw new InputError("Request body must be an object");
  return value as Record<string, unknown>;
}
