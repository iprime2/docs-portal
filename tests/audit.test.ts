import { createHash, createHmac } from "node:crypto";
import { afterEach, beforeEach, describe, expect, it, vi, type MockInstance } from "vitest";
import { audit, auditRef } from "@/lib/audit";

// Made-up values only: a recognisable file name, so a leak would show.
const SECRET = "made-up-audit-secret";
const PATH = "Zebra Papers/zebra-passport-scan.pdf";

let info: MockInstance;
beforeEach(() => {
  vi.stubEnv("AUTH_SECRET", SECRET);
  vi.stubEnv("NEXTAUTH_SECRET", "");
  info = vi.spyOn(console, "info").mockImplementation(() => {});
});
afterEach(() => {
  info.mockRestore();
  vi.unstubAllEnvs();
  vi.useRealTimers();
});

/** The single line written, parsed; fails unless exactly one line with one argument was written. */
function line(): Record<string, unknown> {
  expect(info).toHaveBeenCalledTimes(1);
  expect(info.mock.calls[0]).toHaveLength(1);
  const raw = info.mock.calls[0][0] as string;
  expect(raw).not.toContain("\n");
  return JSON.parse(raw);
}

describe("audit", () => {
  it("writes one JSON line with the marker first, then the event and the time", () => {
    vi.useFakeTimers({ now: new Date("2026-01-02T03:04:05.006Z") });
    audit("signin");
    expect(info.mock.calls).toEqual([['{"audit":1,"event":"signin","at":"2026-01-02T03:04:05.006Z"}']]);
  });

  it("identifies a file only by a 16-hex ref, never by its name or path", () => {
    audit("download", { path: PATH });
    expect(line()).toEqual({ audit: 1, event: "download", at: expect.any(String), ref: auditRef(PATH) });
    expect(auditRef(PATH)).toMatch(/^[0-9a-f]{16}$/);
    expect(info.mock.calls[0][0]).not.toMatch(/zebra|passport|scan|pdf|papers|\//i);
  });

  it("keeps a path with a newline or quotes out of the line, which stays one line", () => {
    audit("download_denied", { path: 'zebra\n"x":"y"/../passport' });
    expect(Object.keys(line())).toEqual(["audit", "event", "at", "ref"]);
    expect(info.mock.calls[0][0]).not.toMatch(/zebra|passport|\.\./);
  });

  it("gives the same path the same ref, and another path or secret another ref", () => {
    const ref = auditRef(PATH);
    expect(auditRef(PATH)).toBe(ref);
    expect(auditRef("Zebra Papers/zebra-passport-scan.PDF")).not.toBe(ref);
    vi.stubEnv("AUTH_SECRET", "another-made-up-secret");
    expect(auditRef(PATH)).not.toBe(ref);
  });

  it("keys the ref as the README's lookup does: HMAC-SHA256 with a key derived from AUTH_SECRET and 'audit-ref'", () => {
    const key = createHmac("sha256", SECRET).update("audit-ref").digest();
    expect(auditRef(PATH)).toBe(createHmac("sha256", key).update(PATH).digest("hex").slice(0, 16));
    // so a list of likely names cannot be matched without the secret
    expect(auditRef(PATH)).not.toBe(createHash("sha256").update(PATH).digest("hex").slice(0, 16));
    expect(auditRef(PATH)).not.toBe(createHmac("sha256", SECRET).update(PATH).digest("hex").slice(0, 16));
  });

  it("uses NEXTAUTH_SECRET when AUTH_SECRET is unset, as Auth.js does", () => {
    const ref = auditRef(PATH);
    vi.stubEnv("AUTH_SECRET", "");
    vi.stubEnv("NEXTAUTH_SECRET", SECRET);
    expect(auditRef(PATH)).toBe(ref);
  });

  it("leaves the ref out without a secret, rather than fall back to an unkeyed hash", () => {
    vi.stubEnv("AUTH_SECRET", "");
    expect(auditRef(PATH)).toBeUndefined();
    audit("download_missing", { path: PATH });
    expect(line()).toEqual({ audit: 1, event: "download_missing", at: expect.any(String) });
  });

  it("leaves the ref out when no path was given", () => {
    audit("download_denied", { path: null });
    audit("download_denied", { path: "" });
    expect(info.mock.calls.map(([raw]) => Object.keys(JSON.parse(raw as string)))).toEqual([
      ["audit", "event", "at"],
      ["audit", "event", "at"],
    ]);
  });

  it("logs GitHub's status as a whole number, and drops anything else", () => {
    audit("download_failed", { path: PATH, status: 503 });
    audit("download_failed", { status: Number.NaN });
    audit("download_failed", { status: "500 https://raw.githubusercontent.com/x?token=t" as never });
    const [first, ...rest] = info.mock.calls.map(([raw]) => JSON.parse(raw as string));
    expect(first).toEqual({ audit: 1, event: "download_failed", at: expect.any(String), ref: auditRef(PATH), status: 503 });
    expect(rest).toEqual([
      { audit: 1, event: "download_failed", at: expect.any(String) },
      { audit: 1, event: "download_failed", at: expect.any(String) },
    ]);
  });

  it("logs a refused account's public login only when it looks like a GitHub login", () => {
    for (const login of ["made-up-user", "someone@example.com", "a\nb", 'x","event":"signin', "x".repeat(40), 12345, ""]) {
      audit("signin_refused", { login });
    }
    const lines = info.mock.calls.map(([raw]) => JSON.parse(raw as string));
    expect(lines[0]).toEqual({ audit: 1, event: "signin_refused", at: expect.any(String), login: "made-up-user" });
    for (const l of lines.slice(1)) expect(l).toEqual({ audit: 1, event: "signin_refused", at: expect.any(String) });
  });

  it("logs a share link's lifetime in hours and a refusal's coarse reason, and drops anything else", () => {
    audit("share_created", { path: PATH, hours: 168 });
    audit("share_opened", { path: PATH });
    for (const reason of ["invalid", "expired", "missing", "changed", "off"] as const) audit("share_refused", { reason });
    audit("share_failed", { path: PATH, status: 502 });
    audit("share_created", { path: PATH, hours: 1.5 });
    audit("share_created", { path: PATH, hours: "24 https://example.com/api/share/token" as never });
    audit("share_refused", { reason: "token abc.def" as never });
    audit("share_refused", { reason: PATH as never });
    const [created, opened, ...rest] = info.mock.calls.map(([raw]) => JSON.parse(raw as string));
    const at = expect.any(String);
    const ref = auditRef(PATH);
    expect(created).toEqual({ audit: 1, event: "share_created", at, ref, hours: 168 });
    expect(opened).toEqual({ audit: 1, event: "share_opened", at, ref });
    expect(rest).toEqual([
      ...["invalid", "expired", "missing", "changed", "off"].map((reason) => ({ audit: 1, event: "share_refused", at, reason })),
      { audit: 1, event: "share_failed", at, ref, status: 502 },
      { audit: 1, event: "share_created", at, ref },
      { audit: 1, event: "share_created", at, ref },
      { audit: 1, event: "share_refused", at },
      { audit: 1, event: "share_refused", at },
    ]);
    expect(JSON.stringify(info.mock.calls)).not.toMatch(/zebra|passport|token|example\.com/i);
  });

  it("copies no field it does not know", () => {
    const extra = { path: PATH, url: "https://raw.githubusercontent.com/x?token=t", email: "a@example.com", githubId: "1001" };
    audit("download", extra as never);
    expect(Object.keys(line())).toEqual(["audit", "event", "at", "ref"]);
  });

  it("never throws, and so never changes a response, when logging fails", () => {
    info.mockImplementation(() => {
      throw new Error("stdout closed");
    });
    expect(() => audit("download", { path: PATH })).not.toThrow();
    expect(info).toHaveBeenCalledTimes(1);
  });
});
