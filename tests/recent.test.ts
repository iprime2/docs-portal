import { beforeEach, describe, expect, it } from "vitest";
import { clearRecent, forgetRecent, parseRecent, RECENT_LIMIT, recentSnapshot, rememberRecent } from "@/lib/recent";

const recent = () => parseRecent(recentSnapshot());

beforeEach(() => {
  const data = new Map<string, string>();
  globalThis.localStorage = {
    getItem: (k: string) => data.get(k) ?? null,
    setItem: (k: string, v: string) => void data.set(k, v),
    removeItem: (k: string) => void data.delete(k),
  } as Storage;
});

describe("recent files", () => {
  it("starts empty", () => {
    expect(recent()).toEqual([]);
  });

  it("puts the newest first and moves a reopened file to the top", () => {
    rememberRecent("a/one.pdf");
    rememberRecent("two.png");
    rememberRecent("a/one.pdf");
    expect(recent()).toEqual(["a/one.pdf", "two.png"]);
  });

  it(`keeps only the last ${RECENT_LIMIT}`, () => {
    for (let i = 0; i < RECENT_LIMIT + 3; i++) rememberRecent(`file-${i}.txt`);
    expect(recent()).toHaveLength(RECENT_LIMIT);
    expect(recent()[0]).toBe(`file-${RECENT_LIMIT + 2}.txt`);
  });

  it("forgets one file, and clears all", () => {
    rememberRecent("keep.pdf");
    rememberRecent("gone.pdf");
    forgetRecent("gone.pdf");
    expect(recent()).toEqual(["keep.pdf"]);
    clearRecent();
    expect(recent()).toEqual([]);
  });

  it("ignores stored text that is not a list of paths", () => {
    expect(parseRecent("not json")).toEqual([]);
    expect(parseRecent('{"a":1}')).toEqual([]);
    expect(parseRecent('["ok.pdf", 3, null]')).toEqual(["ok.pdf"]);
  });

  it("carries on when storage is unavailable", () => {
    // @ts-expect-error simulating a browser without storage
    delete globalThis.localStorage;
    expect(() => rememberRecent("x.pdf")).not.toThrow();
    expect(recent()).toEqual([]);
  });
});
