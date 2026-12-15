import { createCipheriv, hkdfSync, randomBytes } from "node:crypto";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createShareToken, isShareHours, openShareToken, sharingEnabled } from "@/lib/share";

// Made-up values only: a recognisable path, so a leak into the token would show.
const SECRET = "made-up-share-secret-0123456789abcdef";
const PATH = "Zebra Papers/zebra-passport-scan.pdf";
const SHA = "a".repeat(40);
const NOW = Date.UTC(2026, 0, 2, 3, 4, 5);
const HOUR = 3_600_000;

beforeEach(() => vi.stubEnv("SHARE_SECRET", SECRET));
afterEach(() => vi.unstubAllEnvs());

/** Seals any payload the way lib/share.ts does (the documented format), to forge tokens with a known key. */
function seal(payload: unknown, secret = SECRET) {
  const key = Buffer.from(hkdfSync("sha256", secret, "", "share-link-v1", 32));
  const iv = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", key, iv);
  const body = Buffer.concat([cipher.update(JSON.stringify(payload)), cipher.final()]);
  return Buffer.concat([iv, body, cipher.getAuthTag()]).toString("base64url");
}

describe("sharingEnabled", () => {
  it("is on only with a SHARE_SECRET of at least 32 characters", () => {
    expect(sharingEnabled()).toBe(true);
    expect(sharingEnabled("x".repeat(32))).toBe(true);
    expect(sharingEnabled("x".repeat(31))).toBe(false);
    expect(sharingEnabled("")).toBe(false);
    vi.stubEnv("SHARE_SECRET", "");
    expect(sharingEnabled()).toBe(false);
  });

  it("never falls back to AUTH_SECRET", () => {
    vi.stubEnv("SHARE_SECRET", "");
    vi.stubEnv("AUTH_SECRET", SECRET);
    vi.stubEnv("NEXTAUTH_SECRET", SECRET);
    expect(sharingEnabled()).toBe(false);
    expect(() => createShareToken(PATH, SHA, 1, NOW)).toThrow();
    expect(openShareToken(seal({ v: 1, path: PATH, sha: SHA, exp: NOW / 1000 + 60 }), NOW)).toEqual({ ok: false, reason: "off" });
  });

  // every secret Auth.js may read: next-auth reads AUTH_SECRET or NEXTAUTH_SECRET, @auth/core AUTH_SECRET_1..3 (rotation)
  it.each(["AUTH_SECRET", "NEXTAUTH_SECRET", "AUTH_SECRET_1", "AUTH_SECRET_2", "AUTH_SECRET_3"])("is off when SHARE_SECRET is the same as %s, so one leaked value never opens both", (name) => {
    vi.stubEnv(name, SECRET);
    expect(sharingEnabled()).toBe(false);
    expect(() => createShareToken(PATH, SHA, 1, NOW)).toThrow();
    expect(openShareToken(seal({ v: 1, path: PATH, sha: SHA, exp: NOW / 1000 + 60 }), NOW)).toEqual({ ok: false, reason: "off" });
    vi.stubEnv(name, `${SECRET}-other`);
    expect(sharingEnabled()).toBe(true);
  });
});

describe("isShareHours", () => {
  it("accepts exactly 1 hour, 24 hours and 7 days", () => {
    for (const ok of [1, 24, 168]) expect(isShareHours(ok)).toBe(true);
    for (const bad of [0, 2, 23, 25, 48, 167, 169, 720, -1, 1.5, Number.NaN, Infinity, "1", "24", null, undefined, [1], { hours: 1 }]) {
      expect(isShareHours(bad), String(bad)).toBe(false);
    }
  });
});

describe("share tokens", () => {
  it("round-trips the path and the blob sha, and expires after the chosen hours", () => {
    for (const hours of [1, 24, 168] as const) {
      const { token, expires } = createShareToken(PATH, SHA, hours, NOW);
      expect(expires).toBe(NOW + hours * HOUR);
      expect(openShareToken(token, NOW)).toEqual({ ok: true, path: PATH, sha: SHA });
      expect(openShareToken(token, expires - 1000)).toEqual({ ok: true, path: PATH, sha: SHA });
      expect(openShareToken(token, expires)).toEqual({ ok: false, reason: "expired", path: PATH });
      expect(openShareToken(token, expires + 365 * 24 * HOUR)).toEqual({ ok: false, reason: "expired", path: PATH });
    }
  });

  it("is opaque base64url that carries no readable path, and differs each time", () => {
    const a = createShareToken(PATH, SHA, 24, NOW).token;
    const b = createShareToken(PATH, SHA, 24, NOW).token;
    expect(a).toMatch(/^[A-Za-z0-9_-]+$/);
    expect(a).not.toBe(b); // a random IV per token
    for (const t of [a, b]) {
      expect(t).not.toMatch(/zebra|passport|papers|aaaa/i);
      expect(Buffer.from(t, "base64url").toString("latin1")).not.toMatch(/zebra|passport|papers|aaaa|"v"/i);
    }
  });

  it("stays short enough for a chat message for an ordinary path", () => {
    const { token } = createShareToken(PATH, SHA, 168, NOW);
    expect(token.length).toBeLessThan(200);
  });

  it("is AES-256-GCM over {v, path, sha, exp} with a key derived from SHARE_SECRET: a token sealed that way opens", () => {
    const exp = Math.floor(NOW / 1000) + 3600;
    expect(openShareToken(seal({ v: 1, path: PATH, sha: SHA, exp }), NOW)).toEqual({ ok: true, path: PATH, sha: SHA });
  });

  it("refuses any changed byte", () => {
    const { token } = createShareToken(PATH, SHA, 24, NOW);
    const bytes = Buffer.from(token, "base64url");
    for (let i = 0; i < bytes.length; i++) {
      const tampered = Buffer.from(bytes);
      tampered[i] ^= 1;
      expect(openShareToken(tampered.toString("base64url"), NOW), `byte ${i}`).toEqual({ ok: false, reason: "invalid" });
    }
  });

  it("refuses a token made with another key", () => {
    const { token } = createShareToken(PATH, SHA, 24, NOW, "another-made-up-secret-0123456789abc");
    expect(openShareToken(token, NOW)).toEqual({ ok: false, reason: "invalid" });
    expect(openShareToken(seal({ v: 1, path: PATH, sha: SHA, exp: NOW / 1000 + 60 }, "another-made-up-secret-0123456789abc"), NOW)).toEqual({ ok: false, reason: "invalid" });
  });

  it("refuses once SHARE_SECRET changes, which is how every link is cancelled", () => {
    const { token } = createShareToken(PATH, SHA, 168, NOW);
    vi.stubEnv("SHARE_SECRET", "a-new-made-up-share-secret-0123456789");
    expect(openShareToken(token, NOW)).toEqual({ ok: false, reason: "invalid" });
  });

  it.each([
    ["truncated", (t: string) => t.slice(0, -1)],
    ["cut short", (t: string) => t.slice(0, 20)],
    ["extended", (t: string) => `${t}A`],
    ["empty", () => ""],
    ["not base64url", (t: string) => `${t.slice(0, 10)}+/=${t.slice(13)}`],
    ["with a dot", (t: string) => `${t.slice(0, 10)}.${t.slice(10)}`],
    ["padded", (t: string) => `${t}==`],
    ["very long", () => "A".repeat(20_000)],
  ])("refuses a token that is %s", (_, change) => {
    const { token } = createShareToken(PATH, SHA, 24, NOW);
    expect(openShareToken(change(token), NOW)).toEqual({ ok: false, reason: "invalid" });
  });

  it.each([
    ["another version", { v: 2, path: PATH, sha: SHA, exp: NOW / 1000 + 60 }],
    ["no version", { path: PATH, sha: SHA, exp: NOW / 1000 + 60 }],
    ["a version as text", { v: "1", path: PATH, sha: SHA, exp: NOW / 1000 + 60 }],
    ["no path", { v: 1, sha: SHA, exp: NOW / 1000 + 60 }],
    ["a path that is not text", { v: 1, path: ["x"], sha: SHA, exp: NOW / 1000 + 60 }],
    ["a short sha", { v: 1, path: PATH, sha: "abc", exp: NOW / 1000 + 60 }],
    ["an upper-case sha", { v: 1, path: PATH, sha: "A".repeat(40), exp: NOW / 1000 + 60 }],
    ["no expiry", { v: 1, path: PATH, sha: SHA }],
    ["an expiry as text", { v: 1, path: PATH, sha: SHA, exp: String(NOW / 1000 + 60) }],
    ["a fractional expiry", { v: 1, path: PATH, sha: SHA, exp: NOW / 1000 + 60.5 }],
    ["an expiry past 7 days", { v: 1, path: PATH, sha: SHA, exp: NOW / 1000 + 168 * 3600 + 3600 }],
    ["not an object", [1, PATH, SHA]],
    ["null", null],
  ])("refuses a correctly sealed token with %s", (_, payload) => {
    expect(openShareToken(seal(payload), NOW)).toEqual({ ok: false, reason: "invalid" });
  });

  it("refuses a sealed body that is not JSON", () => {
    const key = Buffer.from(hkdfSync("sha256", SECRET, "", "share-link-v1", 32));
    const iv = randomBytes(12);
    const cipher = createCipheriv("aes-256-gcm", key, iv);
    const body = Buffer.concat([cipher.update("not json"), cipher.final()]);
    const token = Buffer.concat([iv, body, cipher.getAuthTag()]).toString("base64url");
    expect(openShareToken(token, NOW)).toEqual({ ok: false, reason: "invalid" });
  });

  it("makes no token for a lifetime other than the three, or without a usable secret", () => {
    for (const hours of [0, 2, 48, 720, 1.5] as never[]) expect(() => createShareToken(PATH, SHA, hours, NOW)).toThrow();
    expect(() => createShareToken(PATH, SHA, 1, NOW, "too-short")).toThrow();
    expect(() => createShareToken(PATH, "not-a-sha", 1, NOW)).toThrow();
  });

  it("is off with a short SHARE_SECRET, whatever the token", () => {
    const { token } = createShareToken(PATH, SHA, 24, NOW);
    vi.stubEnv("SHARE_SECRET", SECRET.slice(0, 31));
    expect(openShareToken(token, NOW)).toEqual({ ok: false, reason: "off" });
  });
});
