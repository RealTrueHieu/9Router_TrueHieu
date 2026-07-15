import { describe, expect, it } from "vitest";
import { getPreset, PROVIDER_PRESETS, supportsProtocol } from "../src/worker/presets";

describe("provider presets", () => {
  it("uses unique ids and complete setup metadata", () => {
    expect(new Set(PROVIDER_PRESETS.map((preset) => preset.id)).size).toBe(PROVIDER_PRESETS.length);
    for (const preset of PROVIDER_PRESETS) {
      expect(preset.name.length).toBeGreaterThan(0);
      expect(preset.apiFormat.length).toBeGreaterThan(0);
      expect(preset.brandColor).toMatch(/^#[0-9a-f]{6}$/i);
      expect(new Set(preset.suggestedModels).size).toBe(preset.suggestedModels.length);
      expect(preset.protocols.length).toBeGreaterThan(0);
      if (preset.id !== "custom") {
        expect(preset.baseUrl).toMatch(/^https:\/\//);
        expect(preset.logo).toMatch(/^\/providers\/.+\.(png|svg)$/);
      }
    }
  });

  it("falls back to the custom preset", () => {
    expect(getPreset("not-configured").id).toBe("custom");
  });

  it("keeps protocol capability checks explicit", () => {
    expect(supportsProtocol("openai", "responses")).toBe(true);
    expect(supportsProtocol("anthropic", "messages")).toBe(true);
    expect(supportsProtocol("anthropic", "chat")).toBe(false);
  });
});
