import { NextRequest } from "next/server";
import { afterEach, beforeEach, describe, expect, it, vi, type MockInstance } from "vitest";
import { auditRef } from "@/lib/audit";
import { clearChangesCache, clearSnapshotCache } from "@/lib/github";
import { createShareToken, openShareToken } from "@/lib/share";

// The download, share and health route handlers and the sign-in callback with the real lib/auth.ts, lib/owner.ts,
// lib/github.ts, lib/share.ts and lib/audit.ts: only Auth.js's session lookup and the network (fetch) are stubbed.
// Made-up files only.

const session = vi.hoisted(() => vi.fn());
type SignIn = (params: { account: { provider: string } | null; profile?: Record<string, unknown> }) => unknown;
type Jwt = (params: { token: Record<string, unknown>; profile?: Record<string, unknown> }) => Record<string, unknown>;
type SessionCallback = (params: { session: Record<string, unknown>; token: Record<string, unknown> }) => Record<string, unknown>;
const nextAuth = vi.hoisted(() => ({ config: undefined as undefined | { callbacks: { signIn: SignIn; jwt: Jwt; session: SessionCallback } } }));
vi.mock("next-auth", () => ({
  default: (config: typeof nextAuth.config) => {
    nextAuth.config = config;
    return { handlers: {}, auth: session };
  },
}));
vi.mock("next-auth/providers/github", () => ({ default: () => ({}) }));
vi.mock("next/cache", () => ({ io: async () => {} }));
vi.mock("next/server", async (importOriginal) => ({ ...(await importOriginal<typeof import("next/server")>()), connection: async () => {} }));

const download = (await import("@/app/api/download/route")).GET;
const health = (await import("@/app/api/health/route")).GET;
const shareRoute = await import("@/app/api/share/[token]/route");
const createShare = (await import("@/app/api/share/route")).POST;

const TOKEN = "made-up-token-1234";
const HEAD = "e".repeat(40);
const LINK = "https://raw.githubusercontent.com/e2e/docs/eee/papers/notes.txt?token=link-token-5678";
const TREE = [
  ["papers/notes.txt", "100644"],
  ["papers/my-secret.txt", "100644"], // denied by default
  ["papers/.hidden.txt", "100644"], // denied by default
  ["papers/link.txt", "120000"], // a symlink: never listed
  ["readme.txt", "100644"],
].map(([path, mode], i) => ({ path, mode, type: "blob", size: 10, sha: String(i + 1).repeat(40) }));
const NOTES_SHA = "1".repeat(40);
const SHARE_SECRET = "made-up-share-link-key-0123456789abcdef";

type Fetch = (url: string, init?: RequestInit) => Promise<Response>;
let fetch: ReturnType<typeof vi.fn<Fetch>>;
let failing: RegExp | null;

function github(overrides: { contents?: () => Response } = {}) {
  return vi.fn<Fetch>(async (url) => {
    if (failing?.test(url)) return new Response("error", { status: 500 });
    if (url.endsWith("/commits/HEAD")) return new Response(HEAD);
    if (url.includes(`/git/trees/${HEAD}`)) return Response.json({ truncated: false, tree: TREE });
    if (url.includes("/contents/")) return overrides.contents?.() ?? Response.json({ type: "file", download_url: LINK });
    throw new Error("unexpected call");
  });
}

const contentsCalls = () => fetch.mock.calls.filter(([url]) => url.includes("/contents/"));
/** The audit lines written, parsed (console.info is spies[3]). */
const audits = () => spies[3].mock.calls.map(([line]) => JSON.parse(line as string));
const line = (event: string, extra: Record<string, unknown> = {}) => ({ audit: 1, event, at: expect.any(String), ...extra });
const get = (query: string) => download(new NextRequest(`http://localhost/api/download${query}`));
const as = (githubId?: string) => session.mockResolvedValue(githubId === undefined ? null : { user: {}, expires: "2099-01-01", githubId });

/** Every share token handed out in a test, so afterEach can check none was logged. */
const issued: string[] = [];

let spies: MockInstance[];
beforeEach(() => {
  vi.stubEnv("GITHUB_TOKEN", TOKEN);
  vi.stubEnv("DOCS_REPO", "e2e/docs");
  vi.stubEnv("ALLOWED_GITHUB_ID", "1001");
  vi.stubEnv("DENY_PATTERNS", "");
  vi.stubEnv("GITHUB_API_URL", "");
  vi.stubEnv("AUTH_SECRET", "made-up-auth-secret");
  vi.stubEnv("SHARE_SECRET", SHARE_SECRET);
  clearSnapshotCache();
  clearChangesCache();
  failing = null;
  fetch = github();
  vi.stubGlobal("fetch", fetch);
  as("1001");
  spies = (["error", "warn", "log", "info", "debug"] as const).map((m) => vi.spyOn(console, m).mockImplementation(() => {}));
});

afterEach(() => {
  // whatever happened, nothing logged carries a path, a file name, the token or GitHub's link
  const logged = JSON.stringify(spies.flatMap((s) => s.mock.calls), (_, v) => (v instanceof Error ? `${v.message} ${v.stack}` : v));
  expect(logged).not.toMatch(/papers|notes|secret|readme|\.\.|made-up-token|link-token|raw\.githubusercontent|made-up-share|api\/share/);
  for (const token of issued.splice(0)) expect(logged).not.toContain(token);
  spies.forEach((s) => s.mockRestore());
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});

describe("GET /api/download", () => {
  it.each([
    ["signed out", undefined],
    ["another GitHub account", "2002"],
    ["a session without an account ID", ""],
  ])("refuses %s with 401 before calling GitHub", async (_, id) => {
    as(id);
    const res = await get("?path=papers%2Fnotes.txt");
    expect(res.status).toBe(401);
    expect(res.headers.get("cache-control")).toBe("private, no-store");
    expect(res.headers.get("location")).toBeNull();
    expect(fetch).not.toHaveBeenCalled();
    expect(audits()).toEqual([line("download_refused", { ref: auditRef("papers/notes.txt") })]);
  });

  it("refuses everyone when no owner is configured", async () => {
    vi.stubEnv("ALLOWED_GITHUB_ID", "");
    as("");
    expect((await get("?path=papers%2Fnotes.txt")).status).toBe(401);
    expect(audits()).toEqual([line("download_refused", { ref: auditRef("papers/notes.txt") })]);
  });

  it("redirects the owner to GitHub's link for a listed file, pinned to the snapshot's commit", async () => {
    const res = await get("?path=papers%2Fnotes.txt");
    expect(res.status).toBe(302);
    expect(res.headers.get("location")).toBe(LINK);
    expect(res.headers.get("cache-control")).toBe("private, no-store");
    expect(res.headers.get("referrer-policy")).toBe("no-referrer");
    expect(contentsCalls().map(([url]) => url)).toEqual([`https://api.github.com/repos/e2e/docs/contents/papers/notes.txt?ref=${HEAD}`]);
    for (const [url, init] of fetch.mock.calls) {
      expect(new URL(url).origin).toBe("https://api.github.com"); // the token goes to GitHub only
      expect((init?.headers as Record<string, string>).Authorization).toBe(`Bearer ${TOKEN}`);
    }
    expect(audits()).toEqual([line("download", { ref: auditRef("papers/notes.txt") })]);
  });

  it("logs the same ref for the same file, and leaves it out without AUTH_SECRET", async () => {
    await get("?path=papers%2Fnotes.txt");
    await get("?path=papers%2Fnotes.txt");
    await get("?path=readme.txt");
    const [a, b, c] = audits().map((l) => l.ref);
    expect(a).toBe(b);
    expect(c).not.toBe(a);
    vi.stubEnv("AUTH_SECRET", "");
    await get("?path=papers%2Fnotes.txt");
    expect(audits()[3]).toEqual(line("download"));
  });

  it.each([
    ["no path", "download_denied", "", null],
    ["an empty path", "download_denied", "?path=", null],
    ["a denied file", "download_denied", "?path=papers%2Fmy-secret.txt", "papers/my-secret.txt"],
    ["a hidden file", "download_denied", "?path=papers%2F.hidden.txt", "papers/.hidden.txt"],
    ["a symlink", "download_missing", "?path=papers%2Flink.txt", "papers/link.txt"],
    ["an unlisted file", "download_missing", "?path=papers%2Fmissing.txt", "papers/missing.txt"],
    ["a folder", "download_missing", "?path=papers", "papers"],
    ["a different case", "download_missing", "?path=Papers%2FNotes.txt", "Papers/Notes.txt"],
    ["a parent segment", "download_denied", "?path=..%2Freadme.txt", "../readme.txt"],
    ["a parent segment inside", "download_denied", "?path=papers%2F..%2Freadme.txt", "papers/../readme.txt"],
    ["an encoded parent segment", "download_denied", "?path=%2e%2e%2Freadme.txt", "../readme.txt"],
    ["a double-encoded slash", "download_missing", "?path=papers%252Fnotes.txt", "papers%2Fnotes.txt"],
    ["a double-encoded parent", "download_missing", "?path=%252e%252e%252Freadme.txt", "%2e%2e%2Freadme.txt"],
    ["a dot segment", "download_denied", "?path=papers%2F.%2Fnotes.txt", "papers/./notes.txt"],
    ["a leading slash", "download_denied", "?path=%2Fpapers%2Fnotes.txt", "/papers/notes.txt"],
    ["a double slash", "download_denied", "?path=papers%2F%2Fnotes.txt", "papers//notes.txt"],
    ["a trailing slash", "download_denied", "?path=papers%2Fnotes.txt%2F", "papers/notes.txt/"],
    ["a backslash", "download_denied", "?path=papers%5Cnotes.txt", "papers\\notes.txt"],
    ["a NUL byte", "download_denied", "?path=papers%2Fnotes.txt%00", "papers/notes.txt\0"],
    ["a very long path", "download_denied", `?path=${"a/".repeat(600)}x`, `${"a/".repeat(600)}x`],
  ])("answers 404 for %s, logs one %s line and asks GitHub for no link", async (_, event, query, path) => {
    const res = await get(query);
    expect(res.status).toBe(404);
    expect(res.headers.get("cache-control")).toBe("private, no-store");
    expect(res.headers.get("location")).toBeNull();
    expect(contentsCalls()).toEqual([]);
    expect(audits()).toEqual([line(event as string, path ? { ref: auditRef(path) } : {})]);
  });

  it("uses the first path when several are given", async () => {
    const res = await get("?path=papers%2Fnotes.txt&path=..%2Fx");
    expect(res.status).toBe(302);
  });

  it.each([
    ["the tree", /\/git\/trees\//],
    ["the head commit", /\/commits\/HEAD$/],
    ["the download link", /\/contents\//],
  ])("answers 502 when GitHub fails on %s, after one retry", async (_, what) => {
    failing = what;
    const res = await get("?path=papers%2Fnotes.txt");
    expect(res.status).toBe(502);
    expect(res.headers.get("cache-control")).toBe("private, no-store");
    expect(res.headers.get("location")).toBeNull();
    expect(fetch.mock.calls.filter(([url]) => what.test(url))).toHaveLength(2);
    expect(audits()).toEqual([line("download_failed", { ref: auditRef("papers/notes.txt"), status: 500 })]);
    expect(spies[0]).not.toHaveBeenCalled(); // one line per event: the audit line replaces "download failed"
  });

  it("answers 502 when the network is down", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => { throw new TypeError("fetch failed"); }));
    const res = await get("?path=papers%2Fnotes.txt");
    expect(res.status).toBe(502);
    expect(audits()).toEqual([line("download_failed", { ref: auditRef("papers/notes.txt"), status: 504 })]);
  });

  it.each([
    ["another host", { type: "file", download_url: "https://evil.example/papers/notes.txt" }],
    ["plain http", { type: "file", download_url: "http://raw.githubusercontent.com/x" }],
    ["a loopback host", { type: "file", download_url: "http://127.0.0.1:9/x" }],
    ["a folder", { type: "dir", download_url: null }],
  ])("answers 502 and redirects nowhere when GitHub's answer points to %s", async (_, body) => {
    fetch = github({ contents: () => Response.json(body) });
    vi.stubGlobal("fetch", fetch);
    const res = await get("?path=papers%2Fnotes.txt");
    expect(res.status).toBe(502);
    expect(res.headers.get("location")).toBeNull();
    expect(audits()).toEqual([line("download_failed", { ref: auditRef("papers/notes.txt"), status: 502 })]);
  });

  it("fails closed without GitHub settings", async () => {
    vi.stubEnv("GITHUB_TOKEN", "");
    const res = await get("?path=papers%2Fnotes.txt");
    expect(res.status).toBe(502);
    expect(fetch).not.toHaveBeenCalled();
    expect(audits()).toEqual([line("download_failed", { ref: auditRef("papers/notes.txt"), status: 500 })]);
  });

  it("answers as usual when writing the audit line fails", async () => {
    spies[3].mockImplementation(() => {
      throw new Error("stdout closed");
    });
    expect((await get("?path=papers%2Fnotes.txt")).status).toBe(302);
    expect((await get("?path=papers%2Fmissing.txt")).status).toBe(404);
    as(undefined);
    expect((await get("?path=papers%2Fnotes.txt")).status).toBe(401);
  });

  it("ignores a non-loopback GITHUB_API_URL, so the token never leaves for it", async () => {
    vi.stubEnv("GITHUB_API_URL", "https://evil.example");
    expect((await get("?path=papers%2Fnotes.txt")).status).toBe(302);
    expect(fetch.mock.calls.every(([url]) => url.startsWith("https://api.github.com/"))).toBe(true);
  });
});

const SITE = "http://localhost";
const shareCall = (method: "GET" | "HEAD" | "POST", token: string) =>
  [new NextRequest(`${SITE}/api/share/${token}`, { method }), { params: Promise.resolve({ token }) }] as const;
/** What following the link does: a browser, a chat app's link preview or a mail scanner. */
const view = (token: string) => shareRoute.GET(...shareCall("GET", token));
/** What tapping the page's button does: a form post back to the same link. */
const tap = (token: string) => shareRoute.POST(...shareCall("POST", token));
/** A token made by the real lib/share.ts with the test's SHARE_SECRET, without the create route. */
const tokenFor = (path: string, sha = NOTES_SHA, now = Date.now(), secret = SHARE_SECRET) => {
  const { token } = createShareToken(path, sha, 1, now, secret);
  issued.push(token);
  return token;
};
/** Status, body and headers: what a visitor can tell responses apart by. */
const seen = async (res: Response) => ({ status: res.status, body: await res.text(), headers: [...res.headers] });

/** Refused by the token alone, with no GitHub call: following the link already answers 404. */
const cheapRefusals: [string, () => string, string, string | null][] = [
  ["a made-up token", () => "x", "invalid", null],
  ["a token of junk", () => "A".repeat(120), "invalid", null],
  ["a token with a changed byte", () => {
    const raw = Buffer.from(tokenFor("papers/notes.txt"), "base64url");
    raw[20] ^= 1;
    return raw.toString("base64url");
  }, "invalid", null],
  ["a token made with another key", () => tokenFor("papers/notes.txt", NOTES_SHA, Date.now(), "another-made-up-share-key-0123456789ab"), "invalid", null],
  ["an expired link", () => tokenFor("papers/notes.txt", NOTES_SHA, Date.now() - 3_601_000), "expired", "papers/notes.txt"],
  ["an unsafe path", () => tokenFor("papers/../readme.txt"), "invalid", null],
  ["a deny-listed file", () => tokenFor("papers/my-secret.txt", "2".repeat(40)), "missing", "papers/my-secret.txt"],
];
/** Refused only against GitHub's tree: following the link shows the page, and the tap answers 404. */
const treeRefusals: [string, () => string, string, string][] = [
  ["a file no longer listed", () => tokenFor("papers/gone.txt"), "missing", "papers/gone.txt"],
  ["a symlink", () => tokenFor("papers/link.txt", "4".repeat(40)), "missing", "papers/link.txt"],
  ["a file whose content changed", () => tokenFor("papers/notes.txt", "f".repeat(40)), "changed", "papers/notes.txt"],
];

describe("GET /api/share/[token]", () => {
  it.each([
    ["signed out", undefined],
    ["another GitHub account", "2002"],
  ])("shows anyone with a good link, %s, a page with one button and nothing about the file, without calling GitHub or logging an open", async (_, id) => {
    as(id);
    const res = await view(tokenFor("papers/notes.txt"));
    expect(res.status).toBe(200);
    expect(res.headers.get("content-type")).toBe("text/html; charset=utf-8");
    expect(res.headers.get("cache-control")).toBe("private, no-store");
    expect(res.headers.get("referrer-policy")).toBe("no-referrer");
    expect(res.headers.get("x-robots-tag")).toMatch(/^noindex/);
    expect(res.headers.get("location")).toBeNull();
    const html = await res.text();
    expect(html).toContain("A file was shared with you.");
    expect(html).toMatch(/<form method="post"><button type="submit">Open the file<\/button><\/form>/); // posts back to this same link
    expect(html).not.toMatch(/<script|\son\w+=|papers|notes|\.txt|e2e|docs|1001|github/i);
    expect(html).not.toContain(NOTES_SHA);
    expect(fetch).not.toHaveBeenCalled();
    expect(session).not.toHaveBeenCalled();
    expect(audits()).toEqual([]);
  });

  it("answers HEAD with the same page check, never calling GitHub (Next.js answers HEAD with GET)", async () => {
    expect("HEAD" in shareRoute).toBe(false);
    const res = await shareRoute.GET(...shareCall("HEAD", tokenFor("papers/notes.txt")));
    expect(res.status).toBe(200);
    expect(res.headers.get("location")).toBeNull();
    expect(fetch).not.toHaveBeenCalled();
    expect(audits()).toEqual([]);
  });

  it.each(cheapRefusals)("refuses %s with the same plain 404 as every other refusal, and one share_refused line", async (_, token, reason, path) => {
    const reference = await seen(await view("x"));
    spies[3].mockClear();
    const res = await view(token());
    expect(await seen(res)).toEqual(reference);
    expect(reference.status).toBe(404);
    expect(reference.body).toBe("Not found");
    expect(res.headers.get("cache-control")).toBe("private, no-store");
    expect(res.headers.get("location")).toBeNull();
    expect(fetch).not.toHaveBeenCalled();
    expect(audits()).toEqual([line("share_refused", path ? { reason, ref: auditRef(path) } : { reason })]);
    expect(session).not.toHaveBeenCalled();
  });

  it.each(treeRefusals)("still shows the page for %s, since only the tap asks GitHub", async (_, token) => {
    const res = await view(token());
    expect(res.status).toBe(200);
    expect(fetch).not.toHaveBeenCalled();
    expect(audits()).toEqual([]);
  });

  it.each([
    ["unset", ""],
    ["shorter than 32 characters", SHARE_SECRET.slice(0, 31)],
    ["the same as AUTH_SECRET", SHARE_SECRET],
  ])("refuses every link with the same 404 when SHARE_SECRET is %s, never falling back to AUTH_SECRET", async (_, secret) => {
    const good = tokenFor("papers/notes.txt");
    const reference = await seen(await view("x"));
    spies[3].mockClear();
    vi.stubEnv("SHARE_SECRET", secret);
    vi.stubEnv("AUTH_SECRET", SHARE_SECRET);
    expect(await seen(await view(good))).toEqual(reference);
    expect(await seen(await tap(good))).toEqual(reference);
    expect(fetch).not.toHaveBeenCalled();
    expect(audits()).toEqual([line("share_refused", { reason: "off" }), line("share_refused", { reason: "off" })]);
  });

  it("answers as usual when writing the audit line fails", async () => {
    spies[3].mockImplementation(() => {
      throw new Error("stdout closed");
    });
    expect((await view(tokenFor("papers/notes.txt"))).status).toBe(200);
    expect((await view("x")).status).toBe(404);
  });
});

describe("POST /api/share/[token] (the page's button)", () => {
  it.each([
    ["signed out", undefined],
    ["another GitHub account", "2002"],
  ])("sends anyone with a good link, %s, to GitHub's link for that file, without looking at the session", async (_, id) => {
    as(id);
    const res = await tap(tokenFor("papers/notes.txt"));
    expect(res.status).toBe(302);
    expect(res.headers.get("location")).toBe(LINK);
    expect(res.headers.get("cache-control")).toBe("private, no-store");
    expect(res.headers.get("referrer-policy")).toBe("no-referrer");
    expect(res.headers.get("x-robots-tag")).toMatch(/^noindex/);
    expect(session).not.toHaveBeenCalled();
    expect(contentsCalls().map(([url]) => url)).toEqual([`https://api.github.com/repos/e2e/docs/contents/papers/notes.txt?ref=${HEAD}`]);
    expect(audits()).toEqual([line("share_opened", { ref: auditRef("papers/notes.txt") })]);
  });

  it.each([...cheapRefusals.map(([n, t, r, p]) => [n, t, r, p, "none"] as const), ...treeRefusals.map(([n, t, r, p]) => [n, t, r, p, "tree"] as const)])(
    "refuses %s with the same plain 404 as following a bad link, and one share_refused line",
    async (_, token, reason, path, calls) => {
      const reference = await seen(await view("x"));
      spies[3].mockClear();
      const res = await tap(token());
      expect(await seen(res)).toEqual(reference);
      expect(res.headers.get("location")).toBeNull();
      expect(contentsCalls()).toEqual([]);
      if (calls === "none") expect(fetch).not.toHaveBeenCalled();
      expect(audits()).toEqual([line("share_refused", path ? { reason, ref: auditRef(path) } : { reason })]);
      expect(session).not.toHaveBeenCalled();
    },
  );

  it.each([
    ["the tree", /\/git\/trees\//],
    ["the download link", /\/contents\//],
  ])("answers 502 when GitHub fails on %s, after one retry, and logs share_failed", async (_, what) => {
    failing = what;
    const res = await tap(tokenFor("papers/notes.txt"));
    expect(res.status).toBe(502);
    expect(res.headers.get("cache-control")).toBe("private, no-store");
    expect(res.headers.get("location")).toBeNull();
    expect(fetch.mock.calls.filter(([url]) => what.test(url))).toHaveLength(2);
    expect(audits()).toEqual([line("share_failed", { ref: auditRef("papers/notes.txt"), status: 500 })]);
  });

  it("answers 502 and redirects nowhere when GitHub's answer points to another host", async () => {
    fetch = github({ contents: () => Response.json({ type: "file", download_url: "https://evil.example/papers/notes.txt" }) });
    vi.stubGlobal("fetch", fetch);
    const res = await tap(tokenFor("papers/notes.txt"));
    expect(res.status).toBe(502);
    expect(res.headers.get("location")).toBeNull();
    expect(audits()).toEqual([line("share_failed", { ref: auditRef("papers/notes.txt"), status: 502 })]);
  });

  it("answers as usual when writing the audit line fails", async () => {
    spies[3].mockImplementation(() => {
      throw new Error("stdout closed");
    });
    expect((await tap(tokenFor("papers/notes.txt"))).status).toBe(302);
    expect((await tap("x")).status).toBe(404);
  });
});

describe("POST /api/share", () => {
  const post = (body: unknown, headers: Record<string, string> = { origin: SITE, host: "localhost" }) =>
    createShare(
      new NextRequest(`${SITE}/api/share`, {
        method: "POST",
        headers: { "content-type": "application/json", ...headers },
        body: typeof body === "string" ? body : JSON.stringify(body),
      }),
    );
  /** The token in a link the route returned, kept for afterEach's log check. */
  const tokenOf = (url: string) => {
    const token = new URL(url).pathname.replace("/api/share/", "");
    issued.push(token);
    return token;
  };

  it.each([1, 24, 168])("makes the owner a link of %i hours to a listed file, on this site", async (hours) => {
    const before = Date.now();
    const res = await post({ path: "papers/notes.txt", hours });
    expect(res.status).toBe(200);
    expect(res.headers.get("cache-control")).toBe("private, no-store");
    const { url, expires } = await res.json();
    expect(url).toMatch(/^http:\/\/localhost\/api\/share\/[A-Za-z0-9_-]+$/);
    expect(url).not.toMatch(/papers|notes/);
    expect(expires).toBeGreaterThanOrEqual(Math.floor(before / 1000) * 1000 + hours * 3_600_000);
    expect(expires).toBeLessThanOrEqual(Date.now() + hours * 3_600_000);
    expect(openShareToken(tokenOf(url))).toEqual({ ok: true, path: "papers/notes.txt", sha: NOTES_SHA });
    expect(contentsCalls()).toEqual([]); // no GitHub link is made, or sent to the browser
    expect(audits()).toEqual([line("share_created", { ref: auditRef("papers/notes.txt"), hours })]);
  });

  it("makes a link that a signed-out visitor can open and tap", async () => {
    const { url } = await (await post({ path: "papers/notes.txt", hours: 24 })).json();
    as(undefined);
    const token = tokenOf(url);
    expect((await view(token)).status).toBe(200);
    const res = await tap(token);
    expect(res.status).toBe(302);
    expect(res.headers.get("location")).toBe(LINK);
    expect(audits().map((l) => l.event)).toEqual(["share_created", "share_opened"]);
  });

  it("builds the link on the address the owner is using, behind a proxy", async () => {
    const res = await post({ path: "papers/notes.txt", hours: 1 }, { origin: "https://docs.example", host: "internal:3000", "x-forwarded-host": "docs.example" });
    expect(res.status).toBe(200);
    expect(tokenOf((await res.json()).url)).toMatch(/^[A-Za-z0-9_-]+$/);
  });

  it.each([
    ["signed out", undefined],
    ["another GitHub account", "2002"],
    ["a session without an account ID", ""],
  ])("refuses %s with 401 before calling GitHub", async (_, id) => {
    as(id);
    const res = await post({ path: "papers/notes.txt", hours: 1 });
    expect(res.status).toBe(401);
    expect(res.headers.get("cache-control")).toBe("private, no-store");
    expect(fetch).not.toHaveBeenCalled();
    expect(audits()).toEqual([]);
  });

  it.each([
    ["another site", { origin: "https://evil.example", host: "localhost" }],
    ["another port", { origin: "http://localhost:3000", host: "localhost" }],
    ["a look-alike host", { origin: "http://localhost.evil.example", host: "localhost" }],
    ["no Origin", { host: "localhost" }],
    ["a null Origin", { origin: "null", host: "localhost" }],
    ["a malformed Origin", { origin: "not a url", host: "localhost" }],
    ["an Origin with a path", { origin: "http://localhost/x", host: "localhost" }],
    ["a forwarded host that is not the Origin", { origin: "http://localhost", host: "localhost", "x-forwarded-host": "evil.example" }],
  ])("refuses a request from %s with 403, even from the owner, before calling GitHub", async (_, headers) => {
    const res = await post({ path: "papers/notes.txt", hours: 1 }, headers as Record<string, string>);
    expect(res.status).toBe(403);
    expect(res.headers.get("cache-control")).toBe("private, no-store");
    expect(fetch).not.toHaveBeenCalled();
    expect(audits()).toEqual([]);
  });

  it.each([
    ["no lifetime", { path: "papers/notes.txt" }],
    ["2 hours", { path: "papers/notes.txt", hours: 2 }],
    ["30 days", { path: "papers/notes.txt", hours: 720 }],
    ["no time at all", { path: "papers/notes.txt", hours: 0 }],
    ["a lifetime as text", { path: "papers/notes.txt", hours: "24" }],
    ["a body that is not JSON", "path=papers/notes.txt&hours=1"],
    ["a JSON array", ["papers/notes.txt", 1]],
    ["JSON null", "null"],
  ])("refuses %s with 400 and makes no link", async (_, body) => {
    const res = await post(body);
    expect(res.status).toBe(400);
    expect(res.headers.get("cache-control")).toBe("private, no-store");
    expect(fetch).not.toHaveBeenCalled();
    expect(audits()).toEqual([]);
  });

  it.each([
    ["no path", { hours: 1 }, false],
    ["a path that is not text", { path: ["papers/notes.txt"], hours: 1 }, false],
    ["a parent segment", { path: "papers/../readme.txt", hours: 1 }, false],
    ["a denied file", { path: "papers/my-secret.txt", hours: 1 }, false],
    ["a hidden file", { path: "papers/.hidden.txt", hours: 1 }, false],
    ["an unlisted file", { path: "papers/gone.txt", hours: 1 }, true],
    ["a symlink", { path: "papers/link.txt", hours: 1 }, true],
    ["a folder", { path: "papers", hours: 1 }, true],
  ])("refuses %s with 404 and makes no link", async (_, body, listed) => {
    const res = await post(body);
    expect(res.status).toBe(404);
    expect(res.headers.get("cache-control")).toBe("private, no-store");
    expect(contentsCalls()).toEqual([]);
    if (!listed) expect(fetch).not.toHaveBeenCalled();
    expect(audits()).toEqual([]);
  });

  it("refuses a listed file whose blob sha GitHub did not give, so a link always names one version", async () => {
    const base = github();
    fetch = vi.fn<Fetch>(async (url, init) =>
      url.includes("/git/trees/") ? Response.json({ truncated: false, tree: TREE.map((e) => ({ ...e, sha: undefined })) }) : base(url, init),
    );
    vi.stubGlobal("fetch", fetch);
    expect((await post({ path: "papers/notes.txt", hours: 1 })).status).toBe(404);
    expect(audits()).toEqual([]);
  });

  it.each([
    ["unset", ""],
    ["too short", "x".repeat(31)],
  ])("answers 404 and makes no link when SHARE_SECRET is %s", async (_, secret) => {
    vi.stubEnv("SHARE_SECRET", secret);
    vi.stubEnv("AUTH_SECRET", SHARE_SECRET);
    const res = await post({ path: "papers/notes.txt", hours: 1 });
    expect(res.status).toBe(404);
    expect(fetch).not.toHaveBeenCalled();
    expect(audits()).toEqual([]);
  });

  it("answers 502 and makes no link when GitHub fails", async () => {
    failing = /\/git\/trees\//;
    const res = await post({ path: "papers/notes.txt", hours: 1 });
    expect(res.status).toBe(502);
    expect(res.headers.get("cache-control")).toBe("private, no-store");
    expect(await res.text()).not.toMatch(/api\/share/);
    expect(audits()).toEqual([]);
  });
});

describe("sign-in (Auth.js signIn callback)", () => {
  const signIn = (profile?: Record<string, unknown>, provider = "github") => nextAuth.config!.callbacks.signIn({ account: { provider }, profile });

  it("lets the owner in and logs one signin line, with nothing about who", () => {
    expect(signIn({ id: 1001, login: "made-up-owner", email: "owner@example.com", name: "Made Up" })).toBe(true);
    expect(audits()).toEqual([line("signin")]);
  });

  it("turns another account away and logs only its public login, as GitHub's profile gives it", () => {
    expect(signIn({ id: 2002, login: "made-up-stranger", email: "stranger@example.com", name: "Made Up" })).toBe(false);
    expect(audits()).toEqual([line("signin_refused", { login: "made-up-stranger" })]);
  });

  it.each([
    ["no owner is configured", () => vi.stubEnv("ALLOWED_GITHUB_ID", ""), { id: 1001, login: "made-up-owner" }, "github"],
    ["another provider", () => {}, { id: 1001, login: "made-up-owner" }, "other"],
    ["a profile without a login", () => {}, { id: 2002 }, "github"],
    ["no profile", () => {}, undefined, "github"],
  ])("turns everyone away when %s, with one signin_refused line", (_, setup, profile, provider) => {
    setup();
    expect(signIn(profile, provider)).toBe(false);
    const [only, ...rest] = audits();
    expect(rest).toEqual([]);
    expect(only.event).toBe("signin_refused");
    expect(Object.keys(only).filter((k) => k !== "login")).toEqual(["audit", "event", "at"]);
  });
});

describe("session contents (Auth.js jwt and session callbacks)", () => {
  const jwt: Jwt = (params) => nextAuth.config!.callbacks.jwt(params);
  const toSession: SessionCallback = (params) => nextAuth.config!.callbacks.session(params);
  // what Auth.js puts in the token at sign-in from GitHub's profile, before the callback
  const signedIn = { sub: "1001", name: "Made Up", email: "owner@example.com", picture: "https://avatars.githubusercontent.com/u/1001?v=4" };

  it("keeps the GitHub ID and login from the profile at sign-in, and nothing else of it", () => {
    const token = jwt({ token: { ...signedIn }, profile: { id: 1001, login: "made-up-owner", bio: "about me", company: "Made Up Ltd" } });
    expect(token).toEqual({ ...signedIn, githubId: "1001", login: "made-up-owner" });
  });

  it("leaves the token as it is on later requests", () => {
    const token = { ...signedIn, githubId: "1001", login: "made-up-owner" };
    expect(jwt({ token: { ...token } })).toEqual(token);
  });

  it("keeps no login that is not a string", () => {
    expect(jwt({ token: { ...signedIn }, profile: { id: 1001, login: { evil: true } } }).login).toBeUndefined();
  });

  it("puts the GitHub ID and login in the session, beside Auth.js's picture", () => {
    const user = { name: "Made Up", email: "owner@example.com", image: signedIn.picture };
    const result = toSession({ session: { user, expires: "2030-01-01T00:00:00.000Z" }, token: { ...signedIn, githubId: "1001", login: "made-up-owner" } });
    expect(result).toEqual({ user, expires: "2030-01-01T00:00:00.000Z", githubId: "1001", login: "made-up-owner" });
  });
});

describe("GET /api/health", () => {
  it("answers 200 without a session when the repository can be listed", async () => {
    as(undefined);
    const res = await health();
    expect(res.status).toBe(200);
    expect(await res.text()).toBe("ok");
    expect(res.headers.get("cache-control")).toBe("no-store");
    expect(session).not.toHaveBeenCalled();
  });

  it.each([
    ["a GitHub error", () => (failing = /./)],
    ["no GitHub settings", () => vi.stubEnv("DOCS_REPO", "")],
    ["a malformed repository name", () => vi.stubEnv("DOCS_REPO", "owner/name/extra")],
  ])("answers 503 with no details on %s", async (_, setup) => {
    setup();
    const res = await health();
    expect(res.status).toBe(503);
    expect(await res.text()).toBe("unavailable");
    expect(res.headers.get("cache-control")).toBe("no-store");
  });
});
