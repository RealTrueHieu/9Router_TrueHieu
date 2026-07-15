import { describe, expect, it } from "vitest";
import { InputError, slug, upstreamUrl } from "../src/worker/validation";

describe("input validation", () => {
  it("normalizes safe slugs", () => {
    expect(slug(" Coding.Fast-1 ")).toBe("coding.fast-1");
  });

  it("rejects ambiguous slugs", () => {
    expect(() => slug("bad route")).toThrow(InputError);
    expect(() => slug("/route")).toThrow(InputError);
    expect(() => slug("route/")).toThrow(InputError);
  });

  it("accepts public HTTPS provider URLs", () => {
    expect(upstreamUrl("https://api.example.com/v1/")).toBe("https://api.example.com/v1");
  });

  it.each([
    "http://api.example.com/v1",
    "https://localhost/v1",
    "https://127.0.0.1/v1",
    "https://10.0.0.4/v1",
    "https://172.16.2.3/v1",
    "https://192.168.1.1/v1",
    "https://100.64.0.1/v1",
    "https://[fc00::1]/v1",
    "https://[2001:db8::1]/v1",
    "https://metadata.internal/v1",
    "https://user:pass@example.com/v1",
  ])("rejects unsafe upstream URL %s", (value) => {
    expect(() => upstreamUrl(value)).toThrow(InputError);
  });
});
