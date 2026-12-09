import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

// The storage page's data path end to end: the real session check (lib/auth with Auth.js's `auth()` stubbed),
// the real snapshot loader and deny-list (lib/github with `fetch` stubbed) and the real report and markup.
// Made-up files only.

const session = vi.hoisted(() => ({ auth: vi.fn() }));
vi.mock("next-auth", () => ({ default: () => ({ handlers: {}, auth: session.auth }) }));
vi.mock("next-auth/providers/github", () => ({ default: () => ({}) }));
vi.mock("next/cache", () => ({ io: async () => {} }));

const { Storage } = await import("@/app/storage/storage");
const { loadStorage } = await import("@/app/storage/load");
const { clearSnapshotCache } = await import("@/lib/github");

const OWNER = "1001";
const COMMIT = "c".repeat(40);
const tree = {
  truncated: false,
  tree: [
    { path: "letters", type: "tree", mode: "040000" },
    { path: "letters/one.pdf", type: "blob", mode: "100644", size: 3 * 1024 * 1024 },
    { path: "photos/beach.jpg", type: "blob", mode: "100644", size: 1024 * 1024 },
    { path: "notes.txt", type: "blob", mode: "100644", size: 2048 },
    // never counted or shown: hidden, credential-like, DENY_PATTERNS, symlink
    { path: ".env", type: "blob", mode: "100644", size: 900 * 1024 * 1024 },
    { path: "keys/my-secret-file.pdf", type: "blob", mode: "100644", size: 900 * 1024 * 1024 },
    { path: "hidden-area/huge.zip", type: "blob", mode: "100644", size: 900 * 1024 * 1024 },
    { path: "letters/link.pdf", type: "blob", mode: "120000", size: 900 * 1024 * 1024 },
  ],
};

type Fetch = (url: string, init?: RequestInit) => Promise<Response>;
const respond = (body: unknown, status = 200) => new Response(typeof body === "string" ? body : JSON.stringify(body), { status });
const github = (status = 200) =>
  vi.fn<Fetch>(async (url) => {
    if (status !== 200) return respond("nope", status);
    if (url.endsWith("/commits/HEAD")) return respond(COMMIT);
    if (url.includes("/git/trees/")) return respond(tree);
    throw new Error("unexpected call");
  });
const render = async () => renderToStaticMarkup(await Storage());
/** What a redirect thrown by `redirect()` carries: Next puts the target in the error's digest. */
const redirectTarget = (e: unknown) => String((e as { digest?: string }).digest ?? "");

beforeEach(() => {
  vi.stubEnv("GITHUB_TOKEN", "test-token");
  vi.stubEnv("DOCS_REPO", "owner/repo");
  vi.stubEnv("ALLOWED_GITHUB_ID", OWNER);
  vi.stubEnv("DENY_PATTERNS", "hidden-area/**");
  clearSnapshotCache();
  session.auth.mockReset().mockResolvedValue({ githubId: OWNER });
});

afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});

describe("storage page", () => {
  it.each([
    ["no session", null],
    ["another account", { githubId: "2002" }],
    ["a session without an ID", {}],
  ])("sends %s to sign in, before asking GitHub", async (_, s) => {
    session.auth.mockResolvedValue(s);
    const fetch = github();
    vi.stubGlobal("fetch", fetch);
    const error = await render().catch((e: unknown) => e);
    expect(redirectTarget(error)).toContain("/signin?callbackUrl=%2Fstorage");
    expect(fetch).not.toHaveBeenCalled();
  });

  it("refuses everyone when no owner is configured", async () => {
    vi.stubEnv("ALLOWED_GITHUB_ID", "");
    vi.stubGlobal("fetch", github());
    expect(redirectTarget(await loadStorage().catch((e: unknown) => e))).toContain("/signin?");
  });

  it("reports the listed files only, from the one snapshot", async () => {
    const fetch = github();
    vi.stubGlobal("fetch", fetch);
    const report = await loadStorage();
    expect(fetch).toHaveBeenCalledTimes(2); // head commit and tree: the snapshot, nothing more
    expect(report).toMatchObject({ count: 3, size: 4 * 1024 * 1024 + 2048 });
    expect(report!.types.map((t) => [t.group, t.percent])).toEqual([
      ["pdf", 75],
      ["image", 25],
      ["doc", 0],
    ]);
    expect(report!.biggest.map((f) => f.path)).toEqual(["letters/one.pdf", "photos/beach.jpg", "notes.txt"]);
    expect(report!.folders.map((f) => f.path)).toEqual(["letters", "photos"]);
  });

  it("shows totals, type bars with words, and links to filters, previews and folders", async () => {
    vi.stubGlobal("fetch", github());
    const html = await render();
    expect(html).toContain("4.0 MB");
    expect(html).toContain("in 3 files");
    expect(html).toContain("Space by type");
    // each type's value is text, not only a bar's width
    expect(html).toMatch(/PDFs<\/span><span[^>]*>75%/);
    expect(html).toMatch(/Documents<\/span><span[^>]*>&lt;1%/);
    expect(html).toContain("1 file · 2 KB");
    expect(html).toContain('href="/browse?type=pdf"');
    expect(html).toContain('href="/browse?type=doc"');
    expect(html).toContain('href="/preview?path=letters%2Fone.pdf"');
    expect(html).toContain('href="/browse?dir=photos"');
    expect(html).toContain("Biggest 3 files");
    expect(html).toContain("Biggest folders");
  });

  it("never shows or counts a denied or symlinked file", async () => {
    vi.stubGlobal("fetch", github());
    const html = await render();
    for (const hidden of [".env", "my-secret-file", "keys", "hidden-area", "huge.zip", "link.pdf", "Archives", "900"]) {
      expect(html, hidden).not.toContain(hidden);
    }
  });

  it("links no filter for a type that has none", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn<Fetch>(async (url) =>
        url.endsWith("/commits/HEAD") ? respond(COMMIT) : respond({ truncated: false, tree: [{ path: "a.zip", type: "blob", mode: "100644", size: 10 }] }),
      ),
    );
    const html = await render();
    expect(html).toContain("Archives");
    expect(html).toContain("100%");
    expect(html).not.toContain("?type=");
  });

  it("says when there are no files", async () => {
    vi.stubGlobal("fetch", vi.fn<Fetch>(async (url) => (url.endsWith("/commits/HEAD") ? respond(COMMIT) : respond({ truncated: false, tree: [] }))));
    const html = await render();
    expect(html).toContain("No files yet");
    expect(html).not.toContain("Space by type");
  });

  it.each([401, 404, 503])("shows a notice, no numbers and logs nothing when GitHub answers %i", async (status) => {
    const log = vi.spyOn(console, "error").mockImplementation(() => {});
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    vi.stubGlobal("fetch", github(status));
    const html = await render();
    expect(html).toContain('role="alert"');
    expect(html).toContain("Could not reach GitHub");
    expect(html).not.toMatch(/\d+ files?\b/);
    expect(log).not.toHaveBeenCalled();
    expect(warn).not.toHaveBeenCalled();
    log.mockRestore();
    warn.mockRestore();
  });

  it("shows a notice when GitHub is not configured", async () => {
    vi.stubEnv("GITHUB_TOKEN", "");
    const fetch = github();
    vi.stubGlobal("fetch", fetch);
    expect(await render()).toContain("Could not reach GitHub");
    expect(fetch).not.toHaveBeenCalled();
  });
});
