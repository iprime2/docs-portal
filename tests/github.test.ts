import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { apiBase, clearChangesCache, clearSnapshotCache, getDownloadUrl, getRecentChanges, getSnapshot, GitHubError } from "@/lib/github";

type Fetch = (url: string, init?: RequestInit) => Promise<Response>;

const COMMIT = "a".repeat(40);
const tree = {
  truncated: false,
  tree: [
    { path: "papers", type: "tree", mode: "040000" },
    { path: "papers/report.pdf", type: "blob", mode: "100644", size: 100, sha: "1".repeat(40) },
    { path: "papers/run.sh", type: "blob", mode: "100755", size: 5, sha: "not-a-sha" },
    { path: "papers/link.pdf", type: "blob", mode: "120000", size: 7, sha: "3".repeat(40) },
    { path: ".env", type: "blob", mode: "100644", size: 3, sha: "4".repeat(40) },
    { path: "vendor", type: "commit", mode: "160000", sha: "5".repeat(40) },
    { path: "private/notes.txt", type: "blob", mode: "100644", size: 1, sha: "1".repeat(40) },
  ],
};

function respond(body: unknown, status = 200) {
  return new Response(typeof body === "string" ? body : JSON.stringify(body), { status });
}

function githubStub() {
  return vi.fn<Fetch>(async (url) => {
    if (url.endsWith("/commits/HEAD")) return respond(COMMIT);
    if (url.includes("/git/trees/")) return respond(tree);
    throw new Error(`unexpected ${url}`);
  });
}

beforeEach(() => {
  vi.stubEnv("GITHUB_TOKEN", "test-token");
  vi.stubEnv("DOCS_REPO", "owner/repo");
  vi.stubEnv("DENY_PATTERNS", "private/**");
  clearSnapshotCache();
  clearChangesCache();
});

afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});

describe("getSnapshot", () => {
  it("lists regular files only, without denied paths, symlinks or submodules", async () => {
    const fetch = githubStub();
    vi.stubGlobal("fetch", fetch);
    const snap = await getSnapshot();
    expect(snap.commit).toBe(COMMIT);
    expect(snap.files).toEqual([
      { path: "papers/report.pdf", size: 100 },
      { path: "papers/run.sh", size: 5 },
    ]);
    // blob ids of listed files only (a denied copy keeps its id out too); a malformed id is dropped
    expect([...snap.shas]).toEqual([["papers/report.pdf", "1".repeat(40)]]);
    expect(fetch.mock.calls[1][0]).toBe(`https://api.github.com/repos/owner/repo/git/trees/${COMMIT}?recursive=1`);
    const init = fetch.mock.calls[0][1]!;
    expect((init.headers as Record<string, string>).Authorization).toBe("Bearer test-token");
  });

  it("caches for a minute, then reloads", async () => {
    const fetch = githubStub();
    vi.stubGlobal("fetch", fetch);
    await getSnapshot(0);
    await getSnapshot(59_000);
    expect(fetch).toHaveBeenCalledTimes(2);
    await getSnapshot(61_000);
    expect(fetch).toHaveBeenCalledTimes(4);
  });

  it("retries a 5xx once, then succeeds", async () => {
    let calls = 0;
    vi.stubGlobal(
      "fetch",
      vi.fn(async (url: string) => {
        calls++;
        if (calls === 1) return respond("boom", 503);
        return url.endsWith("/commits/HEAD") ? respond(COMMIT) : respond(tree);
      }),
    );
    await expect(getSnapshot()).resolves.toMatchObject({ commit: COMMIT });
    expect(calls).toBe(3);
  });

  it("does not retry a 4xx, and does not cache the failure", async () => {
    const fail = vi.fn(async () => respond("nope", 401));
    vi.stubGlobal("fetch", fail);
    await expect(getSnapshot()).rejects.toEqual(new GitHubError(401));
    expect(fail).toHaveBeenCalledTimes(1);
    vi.stubGlobal("fetch", githubStub());
    await expect(getSnapshot()).resolves.toMatchObject({ commit: COMMIT });
  });

  it("gives up after one retry on network errors", async () => {
    const fail = vi.fn(async () => {
      throw new TypeError("fetch failed");
    });
    vi.stubGlobal("fetch", fail);
    await expect(getSnapshot()).rejects.toEqual(new GitHubError(504));
    expect(fail).toHaveBeenCalledTimes(2);
  });

  it("fails closed without configuration", async () => {
    vi.stubEnv("GITHUB_TOKEN", "");
    await expect(getSnapshot()).rejects.toBeInstanceOf(GitHubError);
  });

  it.each(["../x", "owner/..", "./x", "owner/.", "a/b/c", "owner"])(
    "refuses the repository name %s before any request",
    async (repo) => {
      const fetch = vi.fn();
      vi.stubGlobal("fetch", fetch);
      vi.stubEnv("DOCS_REPO", repo);
      await expect(getSnapshot()).rejects.toBeInstanceOf(GitHubError);
      expect(fetch).not.toHaveBeenCalled();
    },
  );
});

describe("getDownloadUrl", () => {
  it("encodes each path segment, pins the commit and returns GitHub's link", async () => {
    const link = "https://raw.githubusercontent.com/owner/repo/abc/a%20b/c.pdf?token=XYZ";
    const fetch = vi.fn<Fetch>(async () => respond({ type: "file", download_url: link }));
    vi.stubGlobal("fetch", fetch);
    await expect(getDownloadUrl("a b/c#1?.pdf", COMMIT)).resolves.toBe(link);
    expect(fetch.mock.calls[0][0]).toBe(
      `https://api.github.com/repos/owner/repo/contents/a%20b/c%231%3F.pdf?ref=${COMMIT}`,
    );
  });

  it.each([
    { type: "file", download_url: "https://evil.example/x" },
    { type: "file", download_url: "http://raw.githubusercontent.com/x" },
    { type: "symlink", download_url: "https://raw.githubusercontent.com/x" },
    { type: "file", download_url: null },
  ])("refuses %j", async (body) => {
    vi.stubGlobal("fetch", vi.fn(async () => respond(body)));
    await expect(getDownloadUrl("a.pdf", COMMIT)).rejects.toEqual(new GitHubError(502));
  });
});

describe("getRecentChanges", () => {
  const sha = (c: string) => c.repeat(40);
  function changesStub(count = 2) {
    return vi.fn<Fetch>(async (url) => {
      if (url.includes("/commits?")) return respond(Array.from({ length: count }, (_, i) => ({ sha: sha("0123456789abcdef"[i]) })).concat([{ sha: "../x" }]));
      const m = url.match(/\/commits\/([0-9a-f]{40})$/);
      if (!m) throw new Error(`unexpected ${url}`);
      return respond({
        commit: { committer: { date: `2026-03-0${(parseInt(m[1][0], 16) % 9) + 1}T00:00:00Z` } },
        files: [
          { filename: `papers/${m[1][0]}.pdf`, status: "modified" },
          { filename: "papers/old.pdf", status: "removed" },
        ],
      });
    });
  }

  it("lists the head's recent commits, then each one's files, leaving removals and bad shas out", async () => {
    const fetch = changesStub();
    vi.stubGlobal("fetch", fetch);
    await expect(getRecentChanges(COMMIT)).resolves.toEqual([
      { date: "2026-03-01T00:00:00Z", paths: ["papers/0.pdf"] },
      { date: "2026-03-02T00:00:00Z", paths: ["papers/1.pdf"] },
    ]);
    expect(fetch.mock.calls[0][0]).toBe(`https://api.github.com/repos/owner/repo/commits?sha=${COMMIT}&per_page=10`);
    expect(fetch).toHaveBeenCalledTimes(3);
  });

  it("makes at most 11 calls", async () => {
    const fetch = changesStub(16);
    vi.stubGlobal("fetch", fetch);
    await getRecentChanges(COMMIT);
    expect(fetch).toHaveBeenCalledTimes(11);
  });

  it("is cached until the head commit changes", async () => {
    const fetch = changesStub();
    vi.stubGlobal("fetch", fetch);
    await getRecentChanges(COMMIT);
    await getRecentChanges(COMMIT);
    expect(fetch).toHaveBeenCalledTimes(3);
    await getRecentChanges(sha("b"));
    expect(fetch).toHaveBeenCalledTimes(6);
  });

  it("fails as a whole, answers from the failure for a minute, then tries again", async () => {
    const now = vi.spyOn(Date, "now").mockReturnValue(1_000_000);
    vi.stubGlobal("fetch", vi.fn(async () => respond("rate limited", 403)));
    await expect(getRecentChanges(COMMIT)).rejects.toEqual(new GitHubError(403));
    const fetch = changesStub();
    vi.stubGlobal("fetch", fetch);
    now.mockReturnValue(1_000_000 + 59_000);
    await expect(getRecentChanges(COMMIT)).rejects.toEqual(new GitHubError(403));
    expect(fetch).not.toHaveBeenCalled();
    now.mockReturnValue(1_000_000 + 60_000);
    await expect(getRecentChanges(COMMIT)).resolves.toHaveLength(2);
    now.mockRestore();
  });

  it("refuses a commit that is not a sha", async () => {
    const fetch = changesStub();
    vi.stubGlobal("fetch", fetch);
    await expect(getRecentChanges("main")).rejects.toEqual(new GitHubError(502));
    expect(fetch).not.toHaveBeenCalled();
  });
});

describe("apiBase (GITHUB_API_URL, for tests only)", () => {
  it.each([undefined, ""])("is GitHub's API when unset (%j)", (value) => {
    expect(apiBase(value)).toBe("https://api.github.com");
  });

  it.each([
    ["http://127.0.0.1:4010", "http://127.0.0.1:4010"],
    ["http://localhost:4010", "http://localhost:4010"],
    ["http://127.0.0.1", "http://127.0.0.1"],
    ["http://LOCALHOST:9/some/path?q=1#x", "http://localhost:9"], // only the origin is kept
  ])("accepts the loopback URL %j", (value, origin) => {
    expect(apiBase(value)).toBe(origin);
  });

  it.each([
    "https://evil.example",
    "http://evil.example:4010",
    "http://localhost.evil.example:4010",
    "http://127.0.0.1.nip.io:4010",
    "http://127.0.0.1@evil.example", // userinfo trick: the host is evil.example
    "http://user:pass@127.0.0.1:4010",
    "http://evil.example#@127.0.0.1",
    "https://127.0.0.1:4010", // plain http only
    "http://[::1]:4010",
    "http://0.0.0.0:4010",
    "http://10.0.0.1:4010",
    "ftp://127.0.0.1",
    "file:///etc/passwd",
    "javascript:alert(1)",
    "127.0.0.1:4010",
    "not a url",
  ])("ignores %j and falls back to GitHub", (value) => {
    expect(apiBase(value)).toBe("https://api.github.com");
  });

  it("never sends the token to a non-loopback override", async () => {
    vi.stubEnv("GITHUB_API_URL", "https://evil.example");
    const fetch = githubStub();
    vi.stubGlobal("fetch", fetch);
    await getSnapshot();
    expect(fetch.mock.calls.map((c) => new URL(c[0]).origin)).toEqual(["https://api.github.com", "https://api.github.com"]);
  });

  it("sends every call to a loopback override", async () => {
    vi.stubEnv("GITHUB_API_URL", "http://127.0.0.1:4010/");
    const fetch = githubStub();
    vi.stubGlobal("fetch", fetch);
    await getSnapshot();
    expect(fetch.mock.calls[0][0]).toBe("http://127.0.0.1:4010/repos/owner/repo/commits/HEAD");
  });

  it("accepts a download link on the fake's own origin only while the override is set", async () => {
    const link = "http://127.0.0.1:4010/raw/a.pdf?token=t";
    vi.stubGlobal("fetch", vi.fn(async () => respond({ type: "file", download_url: link })));
    await expect(getDownloadUrl("a.pdf", COMMIT)).rejects.toEqual(new GitHubError(502));
    vi.stubEnv("GITHUB_API_URL", "http://127.0.0.1:4010");
    await expect(getDownloadUrl("a.pdf", COMMIT)).resolves.toBe(link);
    vi.stubEnv("GITHUB_API_URL", "http://127.0.0.1:4011");
    await expect(getDownloadUrl("a.pdf", COMMIT)).rejects.toEqual(new GitHubError(502));
  });

  it("still refuses other hosts while the override is set", async () => {
    vi.stubEnv("GITHUB_API_URL", "http://127.0.0.1:4010");
    vi.stubGlobal("fetch", vi.fn(async () => respond({ type: "file", download_url: "https://evil.example/x" })));
    await expect(getDownloadUrl("a.pdf", COMMIT)).rejects.toEqual(new GitHubError(502));
  });
});

describe("snapshot facts", () => {
  const EXPIRY = "2027-01-31 12:00:00 UTC"; // made up
  const LOADED = Date.UTC(2026, 11, 15, 12, 0, 0);
  function factsStub({ expiry = EXPIRY as string | null, truncated = false } = {}) {
    const headers: Record<string, string> = expiry === null ? {} : { "GitHub-Authentication-Token-Expiration": expiry };
    return vi.fn<Fetch>(async (url) => {
      if (url.endsWith("/commits/HEAD")) return new Response(COMMIT, { headers });
      if (url.includes("/git/trees/")) return new Response(JSON.stringify({ ...tree, truncated }), { headers });
      throw new Error(`unexpected ${url}`);
    });
  }

  beforeEach(() => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(LOADED);
  });
  afterEach(() => vi.useRealTimers());

  it("keeps when it was read, the token's expiry as GitHub sent it, and how many files the deny-list hides, from the same two calls", async () => {
    const fetch = factsStub();
    vi.stubGlobal("fetch", fetch);
    const snap = await getSnapshot();
    // .env (built-in rule) and private/notes.txt (DENY_PATTERNS); a symlink or submodule is not a hidden file
    expect(snap.facts).toEqual({ loadedAt: LOADED, truncated: false, hidden: 2, tokenExpiration: EXPIRY });
    expect(fetch).toHaveBeenCalledTimes(2);
  });

  it("keeps no expiry when GitHub sends none (a token that does not expire)", async () => {
    vi.stubGlobal("fetch", factsStub({ expiry: null }));
    expect((await getSnapshot()).facts.tokenExpiration).toBeNull();
  });

  it("keeps GitHub's truncated flag, and warns without a path", async () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    vi.stubGlobal("fetch", factsStub({ truncated: true }));
    expect((await getSnapshot()).facts.truncated).toBe(true);
    expect(warn).toHaveBeenCalledTimes(1);
    expect(JSON.stringify(warn.mock.calls)).not.toMatch(/papers|private|\.env|test-token/);
    warn.mockRestore();
  });

  it("is cached with the snapshot: the same facts, and no call, within the minute", async () => {
    const fetch = factsStub();
    vi.stubGlobal("fetch", fetch);
    const first = await getSnapshot(LOADED);
    vi.setSystemTime(LOADED + 30_000);
    expect((await getSnapshot(LOADED + 30_000)).facts).toBe(first.facts);
    expect(fetch).toHaveBeenCalledTimes(2);
  });

  it("counts a hidden file even when every file is hidden", async () => {
    vi.stubEnv("DENY_PATTERNS", "papers/**,private/**");
    vi.stubGlobal("fetch", factsStub());
    const snap = await getSnapshot();
    expect(snap.files).toEqual([]);
    expect(snap.facts.hidden).toBe(4); // papers/report.pdf, papers/run.sh, .env, private/notes.txt
  });
});
