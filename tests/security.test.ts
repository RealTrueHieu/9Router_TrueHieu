import { describe, expect, it } from "vitest";
import { constantTimeEqual, createSession, decryptSecret, encryptSecret, sha256Hex, verifySession } from "../src/worker/security";

function base64Url(bytes: Uint8Array): string {
  let binary = "";
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/g, "");
}

describe("security helpers", () => {
  it("hashes values deterministically", async () => {
    expect(await sha256Hex("truehieu")).toBe("d74a960656b734e070a6d846b46843e8e4e3b5339c40c24029ed67d7ddc61628");
  });

  it("compares strings without accepting different lengths", () => {
    expect(constantTimeEqual("same", "same")).toBe(true);
    expect(constantTimeEqual("same", "same-longer")).toBe(false);
    expect(constantTimeEqual("same", "diff")).toBe(false);
  });

  it("encrypts provider secrets with a random IV", async () => {
    const key = base64Url(crypto.getRandomValues(new Uint8Array(32)));
    const first = await encryptSecret("sk-private", key);
    const second = await encryptSecret("sk-private", key);
    expect(first).not.toBe(second);
    expect(first).not.toContain("sk-private");
    expect(await decryptSecret(first, key)).toBe("sk-private");
    expect(await decryptSecret(second, key)).toBe("sk-private");
  });

  it("signs and verifies expiring admin sessions", async () => {
    const secret = "session-secret-that-is-long-enough";
    const { token } = await createSession(secret, 60);
    const payload = await verifySession(token, secret);
    expect(payload?.role).toBe("admin");
    expect(await verifySession(`${token}tampered`, secret)).toBeNull();
    expect(await verifySession(token, "another-secret")).toBeNull();
  });

  it("rejects expired sessions", async () => {
    const secret = "session-secret";
    const { token } = await createSession(secret, -1);
    expect(await verifySession(token, secret)).toBeNull();
  });
});
