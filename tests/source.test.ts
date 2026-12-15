import { unstable_getResponseFromNextConfig } from "next/experimental/testing/server";
import { NextRequest } from "next/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { clearChangesCache, clearSnapshotCache, getDownloadUrl, getRecentChanges, getSnapshot, GitHubError } from "@/lib/github";
import { getSource, isSourceError } from "@/lib/source";
import * as shareRoute from "@/app/api/share/[token]/route";

// lib/source.ts, the one way the app reads the documents store, over the real GitHub provider (lib/github.ts):
// only the network (fetch) is stubbed. Made-up repository, files and secrets only.

vi.mock("next/server", async (importOriginal) => ({ ...(await importOriginal<typeof import("next/server")>()), connection: async () => {} }));

const REPO = "made-up/docs";
const TOKEN = "made-up-token-1234";
const HEAD = "c".repeat(40);
const PARENT = "d".repeat(40);
const LINK = "https://raw.githubusercontent.com/made-up/docs/ccc/papers/notes.txt?token=link-token-5678";
const blob = (path: string, size: number, sha: string) => ({ path, type: "blob", mode: "100644", size, sha });
const TREE = [
  blob("papers/notes.txt", 10, "1".repeat(40)), // the file of the share link made before this change, below
  blob("papers/report.pdf", 100, "2".repeat(40)),
  blob("drafts/plan.txt", 5, "3".repeat(40)),
  blob(".env", 3, "4".repeat(40)), // denied by default
];

type Fetch = (url: string, init?: RequestInit) => Promise<Response>;
let fetch: ReturnType<typeof vi.fn<Fetch>>;
let tree: typeof TREE;

function github() {
  return vi.fn<Fetch>(async (url) => {
    if (url.endsWith("/commits/HEAD")) return new Response(HEAD);
    if (url.includes(`/git/trees/${HEAD}`)) return Response.json({ truncated: false, tree });
    if (url.includes("/contents/")) return Response.json({ type: "file", download_url: LINK });
    if (url.includes("/commits?sha=")) return Response.json([{ sha: HEAD }, { sha: PARENT }]);
    const commit = url.match(/\/commits\/([0-9a-f]{40})$/)?.[1];
    if (commit === HEAD) return Response.json({ commit: { committer: { date: "2026-12-14T10:00:00Z" } }, files: [{ filename: "papers/report.pdf", status: "modified" }] });
    if (commit === PARENT) return Response.json({ commit: { committer: { date: "2026-12-13T10:00:00Z" } }, files: [{ filename: "drafts/plan.txt", status: "added" }] });
    throw new Error("unexpected call");
  });
}
const calls = () => fetch.mock.calls.map(([url]) => url);

beforeEach(() => {
  vi.stubEnv("GITHUB_TOKEN", TOKEN);
  vi.stubEnv("DOCS_REPO", REPO);
  vi.stubEnv("DENY_PATTERNS", "");
  vi.stubEnv("GITHUB_API_URL", "");
  clearSnapshotCache();
  clearChangesCache();
  tree = TREE.map((entry) => ({ ...entry }));
  fetch = github();
  vi.stubGlobal("fetch", fetch);
});

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe("the GitHub source", () => {
  it("lists the same snapshot as before: the same files and blob shas at the head commit", async () => {
    const snapshot = await getSource().snapshot();
    expect(snapshot).toBe(await getSnapshot()); // the provider's own cached snapshot, untouched
    expect(snapshot.commit).toBe(HEAD);
    expect(snapshot.files).toEqual([
      { path: "papers/notes.txt", size: 10 },
      { path: "papers/report.pdf", size: 100 },
      { path: "drafts/plan.txt", size: 5 },
    ]);
    expect([...snapshot.shas]).toEqual([
      ["papers/notes.txt", "1".repeat(40)],
      ["papers/report.pdf", "2".repeat(40)],
      ["drafts/plan.txt", "3".repeat(40)],
    ]);
    expect(calls()).toEqual([`https://api.github.com/repos/${REPO}/commits/HEAD`, `https://api.github.com/repos/${REPO}/git/trees/${HEAD}?recursive=1`]);
    for (const [, init] of fetch.mock.calls) expect((init?.headers as Record<string, string>).Authorization).toBe(`Bearer ${TOKEN}`);
  });

  it("gives the same download link as before, pinned to the snapshot's commit", async () => {
    const source = getSource();
    const snapshot = await source.snapshot();
    fetch.mockClear();
    await expect(source.downloadUrl("papers/notes.txt", snapshot)).resolves.toBe(LINK);
    await expect(getDownloadUrl("papers/notes.txt", HEAD)).resolves.toBe(LINK);
    const link = `https://api.github.com/repos/${REPO}/contents/papers/notes.txt?ref=${HEAD}`;
    expect(calls()).toEqual([link, link]);
  });

  it("gives the same recent changes as before, from the snapshot's commit", async () => {
    const source = getSource();
    const snapshot = await source.snapshot();
    const changes = await source.recentChanges!(snapshot);
    expect(changes).toBe(await getRecentChanges(HEAD)); // one cache, keyed by the head commit
    expect(changes).toEqual([
      { date: "2026-12-14T10:00:00Z", paths: ["papers/report.pdf"] },
      { date: "2026-12-13T10:00:00Z", paths: ["drafts/plan.txt"] },
    ]);
    expect(calls().slice(2)).toEqual([
      `https://api.github.com/repos/${REPO}/commits?sha=${HEAD}&per_page=10`,
      `https://api.github.com/repos/${REPO}/commits/${HEAD}`,
      `https://api.github.com/repos/${REPO}/commits/${PARENT}`,
    ]);
  });

  it("sends the browser to GitHub's download host, the one the CSP allows", () => {
    expect(getSource().downloadOrigin).toBe("https://raw.githubusercontent.com");
  });

  it.each([
    ["no token", () => vi.stubEnv("GITHUB_TOKEN", "")],
    ["no repository", () => vi.stubEnv("DOCS_REPO", "")],
    ["a malformed repository name", () => vi.stubEnv("DOCS_REPO", "made-up/docs/extra")],
  ])("fails closed with %s, as before: every read is refused with status 500 and nothing is fetched", async (_, setup) => {
    setup();
    const source = getSource(); // choosing the source never throws; the reads fail
    const refused = await source.snapshot().catch((e: unknown) => e);
    expect(refused).toEqual(new GitHubError(500));
    expect(isSourceError(refused) && refused.status).toBe(500);
    const facts = { loadedAt: 0, truncated: false, hidden: 0, tokenExpiration: null };
    const snapshot = { commit: HEAD, files: [{ path: "papers/notes.txt", size: 10 }], shas: new Map(), facts };
    await expect(source.downloadUrl("papers/notes.txt", snapshot)).rejects.toEqual(new GitHubError(500));
    await expect(source.recentChanges!(snapshot)).rejects.toEqual(new GitHubError(500));
    expect(fetch).not.toHaveBeenCalled();
  });

  it("tells the provider's failures apart from errors in the app", async () => {
    expect(isSourceError(new GitHubError(503))).toBe(true);
    for (const other of [new TypeError("cannot read papers/notes.txt"), new Error("GitHub API error 503"), { status: 503 }, null, "503"]) {
      expect(isSourceError(other), String(other)).toBe(false);
    }
  });

  it("applies the deny-list above the provider: a file the provider still lists is left out of files and shas", async () => {
    await getSource().snapshot(); // the provider loads and caches the listing while nothing extra is denied
    vi.stubEnv("DENY_PATTERNS", "drafts/**");
    const cached = await getSnapshot(); // so the provider's own snapshot still lists the file
    expect(cached.files.map((f) => f.path)).toContain("drafts/plan.txt");
    const snapshot = await getSource().snapshot();
    expect(snapshot.files.map((f) => f.path)).toEqual(["papers/notes.txt", "papers/report.pdf"]);
    expect([...snapshot.shas.keys()]).toEqual(["papers/notes.txt", "papers/report.pdf"]);
    expect(snapshot.commit).toBe(HEAD);
    expect(cached.files).toHaveLength(3); // the provider's cached snapshot is not changed
    expect(await getSource().snapshot()).toBe(snapshot); // worked out once per snapshot
    expect(fetch).toHaveBeenCalledTimes(2);
  });

  it("keeps the provider's facts, and counts the files it hides itself in facts.hidden, so Settings never under-counts", async () => {
    const plain = await getSource().snapshot();
    expect(plain.facts).toEqual({ loadedAt: expect.any(Number), truncated: false, hidden: 1, tokenExpiration: null }); // .env, by the provider
    vi.stubEnv("DENY_PATTERNS", "drafts/**"); // the provider's cached snapshot still lists drafts/plan.txt
    const snapshot = await getSource().snapshot();
    expect(snapshot.facts).toEqual({ ...plain.facts, hidden: 2 });
    expect(plain.facts.hidden).toBe(1); // the provider's own facts are not changed
  });
});

describe("key", () => {
  const keyFor = (env: Record<string, string>) => {
    for (const [name, value] of Object.entries(env)) vi.stubEnv(name, value);
    return getSource().key;
  };

  it("is a short hex fingerprint, the same for the same settings on every call", () => {
    const key = getSource().key;
    expect(key).toMatch(/^[0-9a-f]{16}$/);
    expect(getSource().key).toBe(key);
  });

  it("differs for another repository or another API (the fake GitHub), and not for another token", () => {
    const key = getSource().key;
    expect(keyFor({ DOCS_REPO: "made-up/other" })).not.toBe(key);
    expect(keyFor({ DOCS_REPO: REPO, GITHUB_API_URL: "http://127.0.0.1:4310" })).not.toBe(key);
    expect(keyFor({ GITHUB_API_URL: "", GITHUB_TOKEN: "another-made-up-token" })).toBe(key); // a rotated token keeps the cache
  });

  it("names neither the token nor the repository", () => {
    const key = getSource().key;
    for (const part of [TOKEN, REPO, "made-up", "docs", "github"]) expect(key).not.toContain(part);
  });

  it("keys the snapshot cache: another repository is never answered from the first one's", async () => {
    const first = await getSource().snapshot();
    vi.stubEnv("DOCS_REPO", "made-up/other");
    const second = await getSource().snapshot();
    expect(second).not.toBe(first);
    expect(calls().slice(2)).toEqual([`https://api.github.com/repos/made-up/other/commits/HEAD`, `https://api.github.com/repos/made-up/other/git/trees/${HEAD}?recursive=1`]);
    vi.stubEnv("DOCS_REPO", REPO);
    await getSource().snapshot();
    expect(fetch).toHaveBeenCalledTimes(6);
  });

  it("keys the recent-changes cache: the same head commit in another repository is asked for again", async () => {
    const source = getSource();
    const snapshot = await source.snapshot();
    await source.recentChanges!(snapshot);
    vi.stubEnv("DOCS_REPO", "made-up/other");
    fetch.mockClear();
    await getSource().recentChanges!(snapshot);
    expect(calls()[0]).toBe(`https://api.github.com/repos/made-up/other/commits?sha=${HEAD}&per_page=10`);
  });
});

// A share link made before this change, by lib/share.ts at 7b725a1 with the made-up key below, at 2026-12-15T12:00Z
// for 168 hours: papers/notes.txt at blob 1111…. Links bind to the provider's per-file version, which for GitHub
// stays the git blob sha, so links made before still open.
const OLD_TOKEN =
  "KRU7Vn8S47gWHCnhZNLHHRP_Pg8HZgRWxCehEaB4s9phH8hoYvKXHiC8o1a8phCG0B-PYvPeRoFTBy7KGQPSJ02FpPZ4cZUstFaz4p97xSJsxaFhms2yl0RgJeCOFl5DIdK3cX6MnsR3prO5Jj8c0tlDxS29rmgRPoXMTIDIiA";
const MINTED_AT = Date.UTC(2026, 11, 15, 12, 0, 0);

describe("share links made before the source layer", () => {
  beforeEach(() => {
    vi.stubEnv("SHARE_SECRET", "made-up-share-link-key-0123456789abcdef");
    vi.stubEnv("AUTH_SECRET", "made-up-auth-secret");
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(MINTED_AT + 3_600_000);
    vi.spyOn(console, "info").mockImplementation(() => {}); // the audit lines
  });

  const url = `http://localhost/api/share/${OLD_TOKEN}`;
  const ctx = () => ({ params: Promise.resolve({ token: OLD_TOKEN }) }) as Parameters<typeof shareRoute.GET>[1];

  it("still show the page, and the tap still sends the visitor to GitHub's link for that file", async () => {
    expect((await shareRoute.GET(new NextRequest(url), ctx())).status).toBe(200);
    expect(fetch).not.toHaveBeenCalled();
    const res = await shareRoute.POST(new NextRequest(url, { method: "POST" }), ctx());
    expect(res.status).toBe(302);
    expect(res.headers.get("location")).toBe(LINK);
    expect(calls().filter((u) => u.includes("/contents/"))).toEqual([`https://api.github.com/repos/${REPO}/contents/papers/notes.txt?ref=${HEAD}`]);
  });

  it("are still refused once the file changed, as before", async () => {
    tree[0].sha = "f".repeat(40);
    const res = await shareRoute.POST(new NextRequest(url, { method: "POST" }), ctx());
    expect(res.status).toBe(404);
    expect(calls().filter((u) => u.includes("/contents/"))).toEqual([]);
  });
});

// next.config.ts takes the download host from the source: its headers stay byte for byte what they were.
describe("security headers with the GitHub source", () => {
  const common = {
    "x-robots-tag": "noindex, nofollow",
    "x-frame-options": "DENY",
    "x-content-type-options": "nosniff",
    "referrer-policy": "no-referrer",
    "strict-transport-security": "max-age=63072000; includeSubDomains",
    "permissions-policy": "camera=(), microphone=(), geolocation=()",
  };
  const policy = (dev: boolean, avatars: boolean) =>
    [
      "default-src 'self'",
      `script-src 'self' 'unsafe-inline'${dev ? " 'unsafe-eval'" : ""}`,
      "style-src 'self' 'unsafe-inline'",
      `img-src 'self' blob: data:${avatars ? " https://avatars.githubusercontent.com" : ""}`,
      "font-src 'self' data:",
      `connect-src 'self' https://raw.githubusercontent.com${dev ? " ws:" : ""}`,
      "frame-src blob:",
      "worker-src 'self' blob:",
      "object-src 'none'",
      "base-uri 'self'",
      "frame-ancestors 'none'",
      "form-action 'self' https://github.com",
    ].join("; ");
  const sharePage = "default-src 'none'; style-src 'unsafe-inline'; form-action 'self' https://raw.githubusercontent.com; base-uri 'none'; frame-ancestors 'none'";

  it.each([
    ["development", "test", true],
    ["production", "production", false],
  ])("are unchanged in %s", async (_, nodeEnv, dev) => {
    vi.stubEnv("NODE_ENV", nodeEnv);
    vi.resetModules();
    const nextConfig = (await import("@/next.config")).default;
    const headersFor = async (path: string) => {
      const { headers } = await unstable_getResponseFromNextConfig({ url: `https://localhost${path}`, nextConfig });
      headers.delete("content-type"); // the test helper's own response body, not next.config.ts
      return Object.fromEntries(headers);
    };
    expect(await headersFor("/browse")).toEqual({ ...common, "content-security-policy": policy(dev, true) });
    expect(await headersFor("/signin")).toEqual({ ...common, "content-security-policy": policy(dev, false) });
    expect(await headersFor("/api/share/x")).toEqual({ ...common, "content-security-policy": sharePage });
  });
});
