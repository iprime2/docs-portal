import { NextRequest } from "next/server";
import { afterEach, beforeEach, describe, expect, it, vi, type MockInstance } from "vitest";
import { clearChangesCache, clearSnapshotCache } from "@/lib/github";

// The download and health route handlers with the real lib/auth.ts, lib/owner.ts and lib/github.ts: only
// Auth.js's session lookup and the network (fetch) are stubbed. Made-up files only.

const session = vi.hoisted(() => vi.fn());
vi.mock("next-auth", () => ({ default: () => ({ handlers: {}, auth: session }) }));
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
const get = (query: string) => download(new NextRequest(`http://localhost/api/download${query}`));
const as = (githubId?: string) => session.mockResolvedValue(githubId === undefined ? null : { user: {}, expires: "2099-01-01", githubId });

let spies: MockInstance[];
beforeEach(() => {
  vi.stubEnv("GITHUB_TOKEN", TOKEN);
  vi.stubEnv("DOCS_REPO", "e2e/docs");
  vi.stubEnv("ALLOWED_GITHUB_ID", "1001");
  vi.stubEnv("DENY_PATTERNS", "");
  vi.stubEnv("GITHUB_API_URL", "");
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
  });

  it("refuses everyone when no owner is configured", async () => {
    vi.stubEnv("ALLOWED_GITHUB_ID", "");
    as("");
    expect((await get("?path=papers%2Fnotes.txt")).status).toBe(401);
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
  });

  it.each([
    ["no path", ""],
    ["an empty path", "?path="],
    ["a denied file", "?path=papers%2Fmy-secret.txt"],
    ["a hidden file", "?path=papers%2F.hidden.txt"],
    ["a symlink", "?path=papers%2Flink.txt"],
    ["an unlisted file", "?path=papers%2Fmissing.txt"],
    ["a folder", "?path=papers"],
    ["a different case", "?path=Papers%2FNotes.txt"],
    ["a parent segment", "?path=..%2Freadme.txt"],
    ["a parent segment inside", "?path=papers%2F..%2Freadme.txt"],
    ["an encoded parent segment", "?path=%2e%2e%2Freadme.txt"],
    ["a double-encoded slash", "?path=papers%252Fnotes.txt"],
    ["a double-encoded parent", "?path=%252e%252e%252Freadme.txt"],
    ["a dot segment", "?path=papers%2F.%2Fnotes.txt"],
    ["a leading slash", "?path=%2Fpapers%2Fnotes.txt"],
    ["a double slash", "?path=papers%2F%2Fnotes.txt"],
    ["a trailing slash", "?path=papers%2Fnotes.txt%2F"],
    ["a backslash", "?path=papers%5Cnotes.txt"],
    ["a NUL byte", "?path=papers%2Fnotes.txt%00"],
    ["a very long path", `?path=${"a/".repeat(600)}x`],
  ])("answers 404 for %s without asking GitHub for a link", async (_, query) => {
    const res = await get(query);
    expect(res.status).toBe(404);
    expect(res.headers.get("cache-control")).toBe("private, no-store");
    expect(res.headers.get("location")).toBeNull();
    expect(contentsCalls()).toEqual([]);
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
    expect(spies[0]).toHaveBeenCalledWith("download failed", 500);
  });

  it("answers 502 when the network is down", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => { throw new TypeError("fetch failed"); }));
    const res = await get("?path=papers%2Fnotes.txt");
    expect(res.status).toBe(502);
    expect(spies[0]).toHaveBeenCalledWith("download failed", 504);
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
  });

  it("fails closed without GitHub settings", async () => {
    vi.stubEnv("GITHUB_TOKEN", "");
    const res = await get("?path=papers%2Fnotes.txt");
    expect(res.status).toBe(502);
    expect(fetch).not.toHaveBeenCalled();
  });

  it("ignores a non-loopback GITHUB_API_URL, so the token never leaves for it", async () => {
    vi.stubEnv("GITHUB_API_URL", "https://evil.example");
    expect((await get("?path=papers%2Fnotes.txt")).status).toBe(302);
    expect(fetch.mock.calls.every(([url]) => url.startsWith("https://api.github.com/"))).toBe(true);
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
