import { describe, expect, it } from "vitest";
import { CONTENT_SIZE_LIMIT, contentCandidates, matchSnippet, searchContents, SignedOutError } from "@/lib/content-search";
import { queryWords } from "@/lib/tree";

const files = [
  { path: "a/big.txt", size: CONTENT_SIZE_LIMIT + 1 },
  { path: "a/edge.md", size: CONTENT_SIZE_LIMIT },
  { path: "b/list.csv", size: 50 },
  { path: "b/scan.pdf", size: 10 },
  { path: "b/notes.txt", size: 50 },
  { path: "c/tiny.TXT", size: 5 },
  { path: "c/photo.png", size: 1 },
];

describe("contentCandidates", () => {
  it("keeps small text files, smallest first then by path", () => {
    expect(contentCandidates(files, []).map((f) => f.path)).toEqual(["c/tiny.TXT", "b/list.csv", "b/notes.txt", "a/edge.md"]);
  });
  it("leaves out excluded paths, other types and files past the limit", () => {
    expect(contentCandidates(files, ["b/notes.txt"], "doc").map((f) => f.path)).toEqual(["c/tiny.TXT", "a/edge.md"]);
    expect(contentCandidates(files, [], "sheet").map((f) => f.path)).toEqual(["b/list.csv"]);
    expect(contentCandidates(files, [], null, 2)).toHaveLength(2);
  });
});

describe("matchSnippet", () => {
  it("needs every word, ignoring case", () => {
    expect(matchSnippet("The Quick brown fox", queryWords("quick FOX"))).toBe("The Quick brown fox");
    expect(matchSnippet("The quick brown fox", queryWords("quick cat"))).toBeNull();
    expect(matchSnippet("anything", [])).toBeNull();
  });
  it("cuts about 80 characters around the first match and collapses whitespace", () => {
    const text = `${"x".repeat(200)}\n\n  needle   here ${"y".repeat(200)}`;
    const s = matchSnippet(text, ["needle"])!;
    expect(s.startsWith("…") && s.endsWith("…")).toBe(true);
    expect(s).toContain("needle here");
    expect(s.length).toBeLessThanOrEqual(82);
  });
  it("does not cut a short text", () => {
    expect(matchSnippet("only needle", ["needle"])).toBe("only needle");
  });
});

const fakeFetch = (bodies: Record<string, string | number>) =>
  (async (url: string) => {
    const path = new URL(url, "http://x").searchParams.get("path")!;
    const body = bodies[path];
    return typeof body === "number" ? new Response(null, { status: body }) : new Response(body);
  }) as unknown as typeof fetch;

describe("searchContents", () => {
  const list = ["one.txt", "two.txt", "three.txt", "four.txt", "five.txt"].map((path) => ({ path, size: 1 }));

  it("returns matches in order and counts files that could not be read", async () => {
    const progress: number[] = [];
    const result = await searchContents(list, ["needle"], {
      onProgress: (d) => progress.push(d),
      fetchImpl: fakeFetch({ "one.txt": "a needle", "two.txt": "nothing", "three.txt": 500, "four.txt": 404, "five.txt": "NEEDLE end" }),
    });
    expect(result.matches.map((m) => [m.path, m.snippet])).toEqual([["one.txt", "a needle"], ["five.txt", "NEEDLE end"]]);
    expect(result.failed).toBe(2);
    expect(progress.at(-1)).toBe(5);
  });

  it("stops when the session has ended", async () => {
    await expect(searchContents(list, ["needle"], { fetchImpl: fakeFetch({ "one.txt": 401 }) })).rejects.toBeInstanceOf(SignedOutError);
  });

  it("stops when aborted", async () => {
    const ctrl = new AbortController();
    ctrl.abort();
    await expect(searchContents(list, ["needle"], { signal: ctrl.signal, fetchImpl: fakeFetch({}) })).rejects.toThrow();
  });
});
