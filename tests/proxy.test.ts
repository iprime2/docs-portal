import { encode } from "next-auth/jwt";
import { NextRequest } from "next/server";
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi, type MockInstance } from "vitest";

// proxy.ts with the real Auth.js wrapper: sessions are real JWT cookies, as the browser sends them.
const SECRET = "proxy-test-secret";
const COOKIE = "authjs.session-token";
vi.stubEnv("AUTH_SECRET", SECRET);
vi.stubEnv("AUTH_URL", "http://localhost");
vi.stubEnv("ALLOWED_GITHUB_ID", "1001");

const { proxy, config } = await import("@/proxy");

let cookies: Record<string, string>;
beforeAll(async () => {
  const session = async (githubId?: string) =>
    `${COOKIE}=${await encode({ token: githubId ? { sub: githubId, githubId } : { sub: "x" }, secret: SECRET, salt: COOKIE })}`;
  cookies = { owner: await session("1001"), other: await session("2002"), noId: await session() };
});

// Auth.js logs a forged cookie as an error; nothing logged may carry a path or a cookie.
let spies: MockInstance[];
beforeEach(() => {
  spies = (["error", "warn", "log", "info", "debug"] as const).map((m) => vi.spyOn(console, m).mockImplementation(() => {}));
});
afterEach(() => {
  const logged = JSON.stringify(spies.flatMap((s) => s.mock.calls), (_, v) => (v instanceof Error ? `${v.message} ${v.stack} ${String(v.cause)}` : v));
  expect(logged).not.toMatch(/papers|not-a-real-token/);
  for (const cookie of Object.values(cookies)) expect(logged).not.toContain(cookie.split("=")[1]);
  spies.forEach((s) => s.mockRestore());
});

async function call(path: string, who?: "owner" | "other" | "noId" | "forged") {
  const cookie = who === "forged" ? `${COOKIE}=not-a-real-token` : who ? cookies[who] : undefined;
  const req = new NextRequest(`http://localhost${path}`, { headers: cookie ? { cookie } : {} });
  return (await (proxy as unknown as (r: NextRequest, ctx: unknown) => Promise<Response>)(req, {}))!;
}

describe("proxy", () => {
  it("lets the owner through to pages and the API", async () => {
    for (const path of ["/browse", "/api/download?path=papers%2Fa.pdf"]) {
      const res = await call(path, "owner");
      expect(res.headers.get("x-middleware-next")).toBe("1");
      expect(res.status).toBe(200);
    }
  });

  it.each([undefined, "other", "noId", "forged"] as const)("sends %s to sign in from a page, keeping where they were going", async (who) => {
    const res = await call("/browse?dir=papers&q=a b", who);
    expect(res.status).toBe(307);
    const to = new URL(res.headers.get("location")!);
    expect(to.pathname).toBe("/signin");
    expect(to.searchParams.get("callbackUrl")).toBe("/browse?dir=papers&q=a%20b");
  });

  it.each([undefined, "other", "noId", "forged"] as const)("refuses %s on the API with 401 and no-store", async (who) => {
    const res = await call("/api/download?path=papers%2Fa.pdf", who);
    expect(res.status).toBe(401);
    expect(res.headers.get("cache-control")).toBe("no-store");
    expect(res.headers.get("location")).toBeNull();
  });

  it("exempts only the public paths", () => {
    const matcher = new RegExp(`^${config.matcher[0]}$`);
    for (const open of ["/signin", "/api/health", "/api/auth/session", "/icon.svg", "/manifest.webmanifest", "/api/share/AbC-12_x"]) expect(matcher.test(open), open).toBe(false);
    for (const gated of ["/browse", "/preview", "/api/download", "/api/healthz", "/signin/x", "/api/health/x"]) expect(matcher.test(gated), gated).toBe(true);
  });

  it("exempts a share link's path only: making a link, and every near miss, stays behind the gate", () => {
    const matcher = new RegExp(`^${config.matcher[0]}$`);
    for (const gated of ["/api/share", "/api/share/", "/api/sharex", "/api/sharex/abc", "/api/shares/abc", "/api/share/abc/", "/api/share/abc/def", "/api/share/a.b", "/api/share/a%2Fb", "/api/share/..", "/x/api/share/abc", "/share/abc"]) {
      expect(matcher.test(gated), gated).toBe(true);
    }
  });

  it.each([undefined, "other", "forged"] as const)("refuses %s with 401 when making a share link, or on a near miss of the link path", async (who) => {
    for (const path of ["/api/share", "/api/sharex/abc", "/api/share/abc/def"]) {
      const res = await call(path, who);
      expect(res.status, path).toBe(401);
      expect(res.headers.get("cache-control")).toBe("no-store");
    }
  });
});
