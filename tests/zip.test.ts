import { strFromU8, unzipSync } from "fflate";
import { describe, expect, it, vi } from "vitest";
import { buildZip, entryName, ZipError, zipFileName } from "@/lib/zip";

const files = [
  { path: "papers/a.txt", size: 1 },
  { path: "papers/sub/b.txt", size: 1 },
  { path: "papers/c d.txt", size: 1 },
];

function fakeFetch(fail: Record<string, number[]> = {}) {
  const calls: string[] = [];
  const impl = vi.fn(async (input: RequestInfo | URL) => {
    const path = new URL(String(input), "http://localhost").searchParams.get("path")!;
    calls.push(path);
    const statuses = fail[path];
    const status = statuses?.length ? statuses.shift()! : 200;
    return new Response(status === 200 ? `content of ${path}` : "error", { status });
  });
  return { impl: impl as unknown as typeof fetch, calls };
}

describe("buildZip", () => {
  it("zips every file with paths relative to the folder", async () => {
    const { impl } = fakeFetch();
    const progress: number[] = [];
    const zip = await buildZip(files, "papers", (n) => progress.push(n), undefined, impl);
    const out = unzipSync(zip);
    expect(Object.keys(out).sort()).toEqual(["a.txt", "c d.txt", "sub/b.txt"]);
    expect(strFromU8(out["sub/b.txt"])).toBe("content of papers/sub/b.txt");
    expect(progress).toEqual([1, 2, 3]);
  });

  it("retries a failed file once", async () => {
    const { impl, calls } = fakeFetch({ "papers/a.txt": [502] });
    await buildZip(files, "papers", undefined, undefined, impl);
    expect(calls.filter((p) => p === "papers/a.txt")).toHaveLength(2);
  });

  it("fails after the retry", async () => {
    const { impl } = fakeFetch({ "papers/a.txt": [502, 502] });
    await expect(buildZip(files, "papers", undefined, undefined, impl)).rejects.toEqual(new ZipError("failed"));
  });

  it("stops at once when the session has ended", async () => {
    const { impl, calls } = fakeFetch({ "papers/a.txt": [401] });
    await expect(buildZip(files.slice(0, 1), "papers", undefined, undefined, impl)).rejects.toEqual(
      new ZipError("signed-out"),
    );
    expect(calls).toHaveLength(1);
  });

  it("produces an empty zip for no files", async () => {
    expect(Object.keys(unzipSync(await buildZip([], "")))).toEqual([]);
  });
});

describe("names", () => {
  it("names entries and the zip", () => {
    expect(entryName("a/b/c.pdf", "a")).toBe("b/c.pdf");
    expect(entryName("a/b/c.pdf", "")).toBe("a/b/c.pdf");
    expect(zipFileName("a/b c")).toBe("b c.zip");
    expect(zipFileName("")).toBe("documents.zip");
  });
});
