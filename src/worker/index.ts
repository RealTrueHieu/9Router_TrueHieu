import { Hono } from "hono";
import { cors } from "hono/cors";
import { adminApi } from "./api";
import { cleanupOldData } from "./db";
import { routerApi } from "./router";
import type { AppBindings } from "./types";
import { InputError } from "./validation";

const app = new Hono<AppBindings>();

app.use("*", async (c, next) => {
  const requestId = c.req.header("cf-ray") ?? crypto.randomUUID();
  c.set("requestId", requestId);
  await next();
  c.header("x-content-type-options", "nosniff");
  c.header("x-frame-options", "DENY");
  c.header("referrer-policy", "no-referrer");
  c.header("permissions-policy", "camera=(), microphone=(), geolocation=(), payment=()");
  c.header(
    "content-security-policy",
    "default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; connect-src 'self'; font-src 'self'; object-src 'none'; base-uri 'self'; frame-ancestors 'none'; form-action 'self'",
  );
  if (c.req.path.startsWith("/api/") || c.req.path.startsWith("/v1/")) c.header("cache-control", "no-store");
  c.header("x-9router-request-id", requestId);
});

app.use(
  "/v1/*",
  cors({
    origin: "*",
    allowHeaders: ["Authorization", "Content-Type", "X-API-Key"],
    allowMethods: ["GET", "POST", "OPTIONS"],
    exposeHeaders: ["X-9Router-Request-Id", "X-9Router-Provider", "X-9Router-Model", "X-9Router-Fallback-Index"],
    maxAge: 86_400,
  }),
);

app.get("/health", async (c) => {
  await c.env.DB.prepare("SELECT 1").first();
  if (Math.random() < 0.02) c.executionCtx.waitUntil(cleanupOldData(c.env.DB));
  return c.json({ ok: true, service: "truehieu-9router", version: "1.0.0", time: new Date().toISOString() });
});

app.route("/api", adminApi);
app.route("/v1", routerApi);

app.notFound(async (c) => {
  if (c.req.path.startsWith("/api/") || c.req.path.startsWith("/v1/")) {
    return c.json({ error: { message: "Endpoint not found", code: "not_found" } }, 404);
  }
  return c.env.ASSETS.fetch(c.req.raw);
});

app.onError((error, c) => {
  if (error instanceof InputError) {
    return c.json({ error: { message: error.message, code: "invalid_input", field: error.field } }, 400);
  }
  const message = error instanceof Error ? error.message : String(error);
  if (/UNIQUE constraint failed/i.test(message)) {
    return c.json({ error: { message: "That slug or key already exists", code: "conflict" } }, 409);
  }
  console.error("Unhandled worker error", { requestId: c.get("requestId"), message });
  return c.json({ error: { message: "Internal router error", code: "internal_error", request_id: c.get("requestId") } }, 500);
});

export default app;
