import { describe, expect, it } from "vitest";
import { listModelEntries, resolveTargets } from "../src/worker/db";
import type { RouteTargetRow } from "../src/worker/types";

interface MockData {
  route?: { id: string; slug: string; protocol: "chat" | "responses" | "messages" | "embeddings" } | null;
  routeTargets?: RouteTargetRow[];
  catalogTargets?: Array<Omit<RouteTargetRow, "position">>;
  provider?: Omit<RouteTargetRow, "id" | "model" | "position"> & { provider_id: string; route_id: string } | null;
  routes?: Array<{ slug: string; name: string; created_at: string }>;
  catalog?: Array<{ model_id: string; created_at: string; provider_slug: string; provider_name: string }>;
}

function mockDb(data: MockData, queries: string[] = []): D1Database {
  return {
    prepare(sql: string) {
      queries.push(sql);
      let values: unknown[] = [];
      const statement = {
        bind(...bound: unknown[]) {
          values = bound;
          return statement;
        },
        async first<T>() {
          if (sql.includes("FROM routes WHERE slug")) return (data.route ?? null) as T | null;
          if (sql.includes("FROM providers WHERE slug")) return (data.provider ?? null) as T | null;
          throw new Error(`Unexpected first query: ${sql} (${values.join(", ")})`);
        },
        async all<T>() {
          if (sql.includes("FROM route_targets")) return { results: (data.routeTargets ?? []) as T[] };
          if (sql.includes("SELECT pm.id")) return { results: (data.catalogTargets ?? []) as T[] };
          if (sql.includes("SELECT slug, name, created_at FROM routes")) return { results: (data.routes ?? []) as T[] };
          if (sql.includes("SELECT pm.model_id")) return { results: (data.catalog ?? []) as T[] };
          throw new Error(`Unexpected all query: ${sql} (${values.join(", ")})`);
        },
      };
      return statement;
    },
  } as unknown as D1Database;
}

function target(model: string, overrides: Partial<Omit<RouteTargetRow, "position">> = {}): Omit<RouteTargetRow, "position"> {
  return {
    id: "catalog-model",
    route_id: "provider-1",
    provider_id: "provider-1",
    provider_name: "Catalog Provider",
    provider_slug: "catalog-provider",
    provider_preset: "custom",
    base_url: "https://api.example.com/v1",
    api_key_enc: "encrypted",
    auth_style: "bearer",
    provider_enabled: 1,
    cooldown_until: null,
    model,
    ...overrides,
  };
}

describe("model resolution", () => {
  it("keeps an exact saved route ahead of catalog matches", async () => {
    const routeTarget = { ...target("upstream-model"), position: 0 };
    const queries: string[] = [];
    const result = await resolveTargets(
      mockDb(
        {
          route: { id: "route-1", slug: "openai/gpt-oss-120b", protocol: "chat" },
          routeTargets: [routeTarget],
          catalogTargets: [target("openai/gpt-oss-120b")],
        },
        queries,
      ),
      "openai/gpt-oss-120b",
    );

    expect(result.targets).toEqual([routeTarget]);
    expect(queries.some((query) => query.includes("FROM provider_models"))).toBe(false);
  });

  it.each(["openai/gpt-oss-120b", "deepseek-ai/deepseek-v4-pro"])(
    "matches catalog model %s exactly and forwards its full id",
    async (model) => {
      const queries: string[] = [];
      const result = await resolveTargets(
        mockDb({ route: null, catalogTargets: [target(model)] }, queries),
        model,
      );

      expect(result.routeProtocol).toBeNull();
      expect(result.targets).toHaveLength(1);
      expect(result.targets[0].model).toBe(model);
      expect(result.targets[0].position).toBe(0);
      expect(queries.some((query) => query.includes("FROM providers WHERE slug"))).toBe(false);
    },
  );

  it("falls back to provider slug but keeps the full model id intact", async () => {
    const queries: string[] = [];
    const providerFallback = {
      provider_id: "provider-1",
      route_id: "provider-1",
      provider_name: "NVIDIA NIM",
      provider_slug: "openai",
      provider_preset: "custom",
      base_url: "https://integrate.api.nvidia.com/v1",
      api_key_enc: "encrypted",
      auth_style: "bearer" as const,
      provider_enabled: 1,
      cooldown_until: null,
    };
    const result = await resolveTargets(
      mockDb({ route: null, catalogTargets: [], provider: providerFallback }, queries),
      "openai/gpt-oss-120b",
    );

    expect(result.routeProtocol).toBeNull();
    expect(result.targets).toHaveLength(1);
    // Regression: previously this would send "gpt-oss-120b" upstream.
    expect(result.targets[0].model).toBe("openai/gpt-oss-120b");
    expect(queries.some((query) => query.includes("FROM providers WHERE slug"))).toBe(true);
  });
});

describe("model listing", () => {
  it("includes enabled catalog models and lets routes win duplicate ids", async () => {
    const data = await listModelEntries(
      mockDb({
        routes: [{ slug: "openai/gpt-oss-120b", name: "Production route", created_at: "2026-01-01T00:00:00Z" }],
        catalog: [
          {
            model_id: "openai/gpt-oss-120b",
            provider_slug: "groq",
            provider_name: "Groq",
            created_at: "2026-02-01T00:00:00Z",
          },
          {
            model_id: "deepseek-ai/deepseek-v4-pro",
            provider_slug: "custom",
            provider_name: "Custom",
            created_at: "2026-03-01T00:00:00Z",
          },
          {
            model_id: "deepseek-ai/deepseek-v4-pro",
            provider_slug: "second-provider",
            provider_name: "Second Provider",
            created_at: "2026-04-01T00:00:00Z",
          },
        ],
      }),
    );

    expect(data.map((entry) => entry.id)).toEqual([
      "openai/gpt-oss-120b",
      "deepseek-ai/deepseek-v4-pro",
    ]);
    expect(data[0]).toMatchObject({ type: "route", owned_by: "truehieu-router", name: "Production route" });
    expect(data[1]).toMatchObject({ type: "provider_model", owned_by: "custom" });
  });
});
