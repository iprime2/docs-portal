import { NextRequest } from "next/server";
import { afterEach, beforeEach, describe, expect, it, vi, type MockInstance } from "vitest";
import { auditRef } from "@/lib/audit";
import { clearChangesCache, clearSnapshotCache } from "@/lib/github";

// The download and health route handlers and the sign-in callback with the real lib/auth.ts, lib/owner.ts,
// lib/github.ts and lib/audit.ts: only Auth.js's session lookup and the network (fetch) are stubbed. Made-up files only.

const session = vi.hoisted(() => vi.fn());
type SignIn = (params: { account: { provider: string } | null; profile?: Record<string, unknown> }) => unknown;
const nextAuth = vi.hoisted(() => ({ config: undefined as undefined | { callbacks: { signIn: SignIn } } }));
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

const TOKEN = "made-up-token-1234";
const HEAD = "e".repeat(40);
const LINK = "https://raw.githubusercontent.com/e2e/docs/eee/papers/notes.txt?token=link-token-5678";
const TREE = [
  ["papers/notes.txt", "100644"],
  ["papers/my-secret.txt", "100644"], // denied by default
  ["papers/.hidden.txt", "100644"], // denied by default
  ["papers/link.txt", "120000"], // a symlink: never listed
  ["readme.txt", "100644"],
].map(([path, mode]) => ({ path, mode, type: "blob", size: 10 }));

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

let spies: MockInstance[];
beforeEach(() => {
  vi.stubEnv("GITHUB_TOKEN", TOKEN);
  vi.stubEnv("DOCS_REPO", "e2e/docs");
  vi.stubEnv("ALLOWED_GITHUB_ID", "1001");
  vi.stubEnv("DENY_PATTERNS", "");
  vi.stubEnv("GITHUB_API_URL", "");
  vi.stubEnv("AUTH_SECRET", "made-up-auth-secret");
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
  expect(logged).not.toMatch(/papers|notes|secret|readme|\.\.|made-up-token|link-token|raw\.githubusercontent/);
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
