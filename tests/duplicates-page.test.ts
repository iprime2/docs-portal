import { createElement } from "react";
import { renderToReadableStream } from "react-dom/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const auth = vi.hoisted(() => ({ requireOwner: vi.fn(), ownerAccount: vi.fn() }));
vi.mock("@/lib/auth", () => auth);

const { default: DuplicatesPage } = await import("@/app/browse/duplicates/page");
const { clearSnapshotCache } = await import("@/lib/github");

const COMMIT = "c".repeat(40);
const SAME = "1".repeat(40);
const OTHER = "2".repeat(40);
const EMPTY = "e69de29bb2d1d6434b8b29ae775ad8c2e48c5391";
type Entry = { path: string; type: string; mode: string; size: number; sha: string };
const blob = (path: string, size: number, sha: string): Entry => ({ path, type: "blob", mode: "100644", size, sha });

let tree: Entry[] = [];
const fetchStub = vi.fn(async (url: string) => {
  if (url.endsWith("/commits/HEAD")) return new Response(COMMIT);
  if (url.includes("/git/trees/")) return new Response(JSON.stringify({ truncated: false, tree }));
  throw new Error("unexpected request");
});

/** Server-renders the page to HTML, as Next does for the owner. */
async function render(): Promise<string> {
  const stream = await renderToReadableStream(createElement(DuplicatesPage));
  await stream.allReady;
  return (await new Response(stream).text()).replaceAll("<!-- -->", "");
}

beforeEach(() => {
  vi.stubEnv("GITHUB_TOKEN", "test-token");
  vi.stubEnv("DOCS_REPO", "owner/repo");
  vi.stubEnv("DENY_PATTERNS", "private/**");
  vi.stubGlobal("fetch", fetchStub);
  clearSnapshotCache();
  fetchStub.mockClear();
  auth.requireOwner.mockReset().mockResolvedValue({ login: "made-up-owner", image: null });
  auth.ownerAccount.mockReset().mockResolvedValue({ login: "made-up-owner", image: null });
  tree = [
    blob("papers/scan.pdf", 2048, SAME),
    blob("archive/scan copy.pdf", 2048, SAME),
    blob("private/scan.pdf", 2048, SAME), // denied: must not appear or count
    blob("notes/a.txt", 10, OTHER),
    blob("notes/b.txt", 10, OTHER),
    blob("private/b.txt", 10, OTHER),
    blob("unique.txt", 5, "3".repeat(40)),
    blob("x/.keep", 0, EMPTY),
    blob("y/.keep", 0, EMPTY),
  ];
});

afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});

describe("/browse/duplicates", () => {
  it("checks the session before asking GitHub, and stops when it refuses", async () => {
    auth.requireOwner.mockRejectedValue(new Error("NEXT_REDIRECT"));
    const html = await render().catch(() => "");
    expect(auth.requireOwner).toHaveBeenCalledWith("/browse/duplicates");
    expect(fetchStub).not.toHaveBeenCalled();
    expect(html).not.toContain("scan");
  });

  it("lists the listed copies, largest waste first, with links to their previews and no denied file", async () => {
    const html = await render();
    expect(html).toContain("2 duplicate groups, 2 KB could be freed");
    expect(html).toContain("2 copies · 2 KB wasted");
    expect(html).toContain("2 copies · 10 B wasted");
    expect(html.indexOf("scan copy.pdf")).toBeLessThan(html.indexOf("a.txt"));
    expect(html).toContain(`title="scan copy.pdf, scan.pdf"`); // a group's names, each once
    expect(html).toContain(`title="a.txt, b.txt"`);
    expect(html).toContain(`href="/preview?path=papers%2Fscan.pdf"`);
    expect(html).toContain(`href="/preview?path=archive%2Fscan%20copy.pdf"`);
    expect(html).not.toContain("private");
    expect(html).not.toContain(".keep"); // empty files are left out
    expect(html).not.toContain("unique.txt");
    // read-only: nothing on the page says delete or remove (React's streaming script, which calls removeChild, aside)
    const outsideScripts = html.split(/<\/script/i).map((part) => part.split(/<script/i)[0]).join("");
    expect(outsideScripts).not.toMatch(/delete|remove/i);
  });

  it("says so when there are no duplicates", async () => {
    tree = [blob("a.txt", 1, SAME), blob("private/a.txt", 1, SAME)];
    const html = await render();
    expect(html).toContain("No duplicate files");
    expect(html).not.toContain("could be freed");
  });

  it("shows an error, not an empty list, when GitHub fails", async () => {
    fetchStub.mockImplementation(async () => new Response("down", { status: 503 }));
    const html = await render();
    expect(html).toContain("Could not reach GitHub");
    expect(html).not.toContain("No duplicate files");
  });
});
