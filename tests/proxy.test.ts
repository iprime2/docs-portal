import { existsSync, readdirSync } from "node:fs";
import { join, relative, sep } from "node:path";
import { fileURLToPath } from "node:url";
import { encode } from "next-auth/jwt";
import { unstable_doesMiddlewareMatch, unstable_getResponseFromNextConfig } from "next/experimental/testing/server";
import { NextRequest } from "next/server";
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi, type MockInstance } from "vitest";

// proxy.ts with the real Auth.js wrapper: sessions are real JWT cookies, as the browser sends them.
const SECRET = "proxy-test-secret";
const COOKIE = "authjs.session-token";
vi.stubEnv("AUTH_SECRET", SECRET);
vi.stubEnv("AUTH_URL", "http://localhost");
vi.stubEnv("ALLOWED_GITHUB_ID", "1001");

const { proxy, config } = await import("@/proxy");
const nextConfig = (await import("@/next.config")).default;
/** Whether the proxy runs for a URL, by Next.js's own matcher (the build adds `_next/data` and `.rsc` forms). */
const gated = (url: string) => unstable_doesMiddlewareMatch({ config, nextConfig, url });

let cookies: Record<string, string>;
beforeAll(async () => {
  const session = async (githubId?: string, more = {}) =>
    `${COOKIE}=${await encode({ token: githubId ? { sub: githubId, githubId, ...more } : { sub: "x" }, secret: SECRET, salt: COOKIE })}`;
  // `big`: a made-up claim long enough that Auth.js splits the renewed cookie into chunks (authjs.session-token.0, .1)
  cookies = { owner: await session("1001"), other: await session("2002"), noId: await session(), big: await session("1001", { login: "x".repeat(5000) }) };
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

async function call(path: string, who?: "owner" | "other" | "noId" | "big" | "forged", headers: Record<string, string> = {}) {
  const cookie = who === "forged" ? `${COOKIE}=not-a-real-token` : who ? cookies[who] : undefined;
  const req = new NextRequest(`http://localhost${path}`, { headers: { ...headers, ...(cookie ? { cookie } : {}) } });
  return (await (proxy as unknown as (r: NextRequest, ctx: unknown) => Promise<Response>)(req, {}))!;
}

// What browsers send with a page load, and with fetch() (Next.js's link prefetches and client-side navigations, and
// the app's own fetch calls).
const PAGE_LOAD = { "sec-fetch-dest": "document", "sec-fetch-mode": "navigate" };
const FETCH = { "sec-fetch-dest": "empty", "sec-fetch-mode": "cors" };
/** The session cookie (or its chunks) a response sets, by name. */
const sessionCookies = (res: Response) => res.headers.getSetCookie().filter((c) => /^authjs\.session-token(\.\d+)?=/.test(c));
const DAY = 24 * 60 * 60 * 1000;

describe("proxy", () => {
  it("lets the owner through to pages and the API", async () => {
    for (const path of ["/browse", "/api/download?path=papers%2Fa.pdf"]) {
      const res = await call(path, "owner");
      expect(res.headers.get("x-middleware-next")).toBe("1");
      expect(res.status).toBe(200);
    }
  });

  it("renews the owner's session for 7 days on a page load", async () => {
    const res = await call("/browse", "owner", PAGE_LOAD);
    expect(res.headers.get("x-middleware-next")).toBe("1");
    const renewed = sessionCookies(res);
    expect(renewed).toHaveLength(1);
    expect(renewed[0]).toMatch(/^authjs\.session-token=[^;]+;/);
    const expires = Date.parse(/;\s*Expires=([^;]+)/i.exec(renewed[0])![1]);
    expect(Math.abs(expires - (Date.now() + 7 * DAY))).toBeLessThan(60_000);
  });

  it.each([
    ["a fetch (prefetch, client-side navigation, the app's own calls)", "/browse", FETCH],
    ["an API fetch", "/api/download?path=papers%2Fa.pdf", FETCH],
    ["a speculative page load (prefetch or prerender)", "/browse", { ...PAGE_LOAD, "sec-purpose": "prefetch;prerender" }],
    ["a request without Sec-Fetch headers", "/browse", {}],
  ])("never sets the session cookie on %s: one answered after Sign out would undo it", async (_, path, headers) => {
    const res = await call(path, "owner", headers);
    expect(res.headers.get("x-middleware-next")).toBe("1");
    expect(sessionCookies(res)).toEqual([]);
    // Auth.js's other cookies are left as they are
    expect(res.headers.getSetCookie().some((c) => c.startsWith("authjs.csrf-token="))).toBe(true);
  });

  it("treats a session split into chunks the same way: every chunk on a page load, none on a fetch", async () => {
    const written = sessionCookies(await call("/browse", "big", PAGE_LOAD)).filter((c) => !/^[^=]+=;/.test(c)); // not the clears
    expect(written.map((c) => c.split("=")[0]).sort()).toEqual(["authjs.session-token.0", "authjs.session-token.1"]);
    expect(sessionCookies(await call("/browse", "big", FETCH))).toEqual([]);
  });

  it("does the same with the __Secure- cookie Auth.js uses on https, as in production", async () => {
    const name = `__Secure-${COOKIE}`;
    const cookie = `${name}=${await encode({ token: { sub: "1001", githubId: "1001" }, secret: SECRET, salt: name })}`;
    const names = async (headers: Record<string, string>) => {
      const req = new NextRequest("https://localhost/browse", { headers: { ...headers, cookie } });
      const res = (await (proxy as unknown as (r: NextRequest, ctx: unknown) => Promise<Response>)(req, {}))!;
      expect(res.headers.get("x-middleware-next")).toBe("1");
      return res.headers.getSetCookie().map((c) => c.split("=")[0]);
    };
    vi.stubEnv("AUTH_URL", "https://localhost");
    try {
      expect(await names(PAGE_LOAD)).toContain(name);
      expect(await names(FETCH)).not.toContain(name);
    } finally {
      vi.stubEnv("AUTH_URL", "http://localhost");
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
    for (const open of ["/signin", "/api/health", "/api/auth/session", "/icon.svg", "/manifest.webmanifest", "/api/share/AbC-12_x"]) expect(gated(open), open).toBe(false);
    for (const path of ["/browse", "/preview", "/settings", "/api/download", "/api/healthz", "/signin/x", "/api/health/x"]) expect(gated(path), path).toBe(true);
  });

  it("exempts a share link's path only: making a link, and every near miss, stays behind the gate", () => {
    expect(gated("/api/share/AbC-12_x?x=1")).toBe(false);
    for (const path of [
      "/api/share",
      "/api/share/",
      "/api/share/x/",
      "/api/share/x.rsc",
      "/api/share/a.b",
      "/api/share/a%2Fb",
      "/api/share/..",
      "/api/share/../browse",
      "/API/share/x",
      "/api/Share/x",
      "/_next/data/made-up-build/api/share/x.json",
      "/api/sharex",
      "/api/sharex/abc",
      "/api/shares/abc",
      "/api/share/abc/def",
      "/x/api/share/abc",
      "/share/abc",
    ]) {
      expect(gated(path), path).toBe(true);
    }
  });

  it("has no file under /api/share/ but the two routes the exemption is written for", () => {
    // proxy.ts exempts any one segment after /api/share/: a new route there (a sibling of [token], or one in a
    // route group), a metadata file (icon.tsx, opengraph-image.tsx, sitemap.ts...) or a file in public/api/ would
    // be public without a session. Add one only with its own gate, then list it here.
    const app = fileURLToPath(new URL("../app", import.meta.url));
    const files = readdirSync(app, { recursive: true, withFileTypes: true })
      .filter((entry) => !entry.isDirectory())
      .map((entry) => relative(app, join(entry.parentPath, entry.name)).split(sep).join("/"))
      .filter((file) => /^api\/share\//.test(file.split("/").filter((s) => !/^\(.*\)$|^@/.test(s)).join("/")));
    expect(files.sort()).toEqual(["api/share/[token]/route.ts", "api/share/route.ts"]);
    expect(existsSync(fileURLToPath(new URL("../public/api", import.meta.url)))).toBe(false);
  });

  it.each([undefined, "other", "forged"] as const)("refuses %s with 401 when making a share link, or on a near miss of the link path", async (who) => {
    for (const path of ["/api/share", "/api/sharex/abc", "/api/share/abc/def"]) {
      const res = await call(path, who);
      expect(res.status, path).toBe(401);
      expect(res.headers.get("cache-control")).toBe("no-store");
    }
  });
});

// next.config.ts's headers, as Next.js applies them (a later entry replaces a header of the same name). The live
// check after a deploy is the README's `curl -sI`, since Vercel serves these from the build's routes.
describe("security headers", () => {
  const headersFor = async (path: string) => (await unstable_getResponseFromNextConfig({ url: `https://localhost${path}`, nextConfig })).headers;
  const sharePagePolicy =
    "default-src 'none'; style-src 'unsafe-inline'; form-action 'self' https://raw.githubusercontent.com; base-uri 'none'; frame-ancestors 'none'";
  const global = {
    "x-robots-tag": "noindex, nofollow",
    "x-frame-options": "DENY",
    "x-content-type-options": "nosniff",
    "referrer-policy": "no-referrer",
    "strict-transport-security": "max-age=63072000; includeSubDomains",
    "permissions-policy": "camera=(), microphone=(), geolocation=()",
  };

  it("gives a share link's page its own CSP as the only one, and keeps the other global headers", async () => {
    const headers = await headersFor("/api/share/x");
    expect(headers.get("content-security-policy")).toBe(sharePagePolicy); // two policies would read "a, b"
    for (const [name, value] of Object.entries(global)) expect(headers.get(name), name).toBe(value);
  });

  it("keeps the global CSP everywhere else, near misses of the link path included", async () => {
    const policy = (await headersFor("/browse")).get("content-security-policy");
    expect(policy).toMatch(/^default-src 'self'; /);
    expect(policy).toContain("form-action 'self' https://github.com");
    expect(policy).not.toContain(",");
    for (const path of ["/api/share", "/api/share/a/b"]) {
      const headers = await headersFor(path);
      expect(headers.get("content-security-policy"), path).toBe(policy);
      for (const [name, value] of Object.entries(global)) expect(headers.get(name), `${path} ${name}`).toBe(value);
    }
  });

  it("lets signed-in pages show GitHub's avatar, from that one host only", async () => {
    for (const path of ["/browse", "/preview", "/settings", "/storage", "/tools", "/signin/x"]) {
      const policy = (await headersFor(path)).get("content-security-policy");
      expect(policy, path).toContain("; img-src 'self' blob: data: https://avatars.githubusercontent.com; ");
      expect(policy!.match(/https:\/\/[^\s;]+/g), path).toEqual(["https://avatars.githubusercontent.com", "https://raw.githubusercontent.com", "https://github.com"]);
    }
  });

  it("keeps the avatar host out of the public sign-in page's CSP, as its only one, with the other global headers", async () => {
    const signedIn = (await headersFor("/browse")).get("content-security-policy")!;
    for (const path of ["/signin", "/signin?error=AccessDenied&callbackUrl=%2Fbrowse"]) {
      const headers = await headersFor(path);
      const policy = headers.get("content-security-policy");
      expect(policy, path).toBe(signedIn.replace(" https://avatars.githubusercontent.com", ""));
      expect(policy, path).toContain("; img-src 'self' blob: data:; ");
      for (const [name, value] of Object.entries(global)) expect(headers.get(name), `${path} ${name}`).toBe(value);
    }
  });
});
