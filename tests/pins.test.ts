import { beforeEach, describe, expect, it } from "vitest";
import {
  clearPinnedFiles,
  clearPins,
  forgetPinnedFile,
  parsePinnedFiles,
  parsePins,
  PIN_LIMIT,
  pinnedFilesSnapshot,
  pinsSnapshot,
  togglePin,
  togglePinnedFile,
} from "@/lib/pins";

const pins = () => parsePins(pinsSnapshot());
const files = () => parsePinnedFiles(pinnedFilesSnapshot());
let data: Map<string, string>;

beforeEach(() => {
  data = new Map<string, string>();
  globalThis.localStorage = {
    getItem: (k: string) => data.get(k) ?? null,
    setItem: (k: string, v: string) => void data.set(k, v),
    removeItem: (k: string) => void data.delete(k),
  } as Storage;
});

describe("pinned folders", () => {
  it("pins in order and unpins on a second toggle", () => {
    togglePin("a");
    togglePin("b/c");
    expect(pins()).toEqual(["a", "b/c"]);
    togglePin("a");
    expect(pins()).toEqual(["b/c"]);
  });

  it(`keeps at most ${PIN_LIMIT}, dropping the oldest`, () => {
    for (let i = 0; i < PIN_LIMIT + 2; i++) togglePin(`folder-${i}`);
    expect(pins()).toHaveLength(PIN_LIMIT);
    expect(pins()[0]).toBe("folder-2");
  });

  it("ignores bad stored data and clears", () => {
    localStorage.setItem("pinned-folders", "{not json");
    expect(pins()).toEqual([]);
    localStorage.setItem("pinned-folders", JSON.stringify(["ok", 3, null]));
    expect(pins()).toEqual(["ok"]);
    clearPins();
    expect(pins()).toEqual([]);
  });

  it("is a no-op without storage", () => {
    // @ts-expect-error simulate a browser with storage blocked
    delete globalThis.localStorage;
    expect(() => togglePin("a")).not.toThrow();
    expect(pins()).toEqual([]);
  });
});

describe("pinned files", () => {
  it("starts empty", () => {
    expect(files()).toEqual([]);
    expect(pinnedFilesSnapshot()).toBe("[]");
  });

  it("pins one file, and unpins it on a second toggle", () => {
    togglePinnedFile("a/one.pdf");
    expect(files()).toEqual(["a/one.pdf"]);
    togglePinnedFile("a/one.pdf");
    expect(files()).toEqual([]);
  });

  it("keeps the order pinned, and unpinning one leaves the rest in order", () => {
    togglePinnedFile("x.pdf");
    togglePinnedFile("y/z.png");
    togglePinnedFile("w.txt");
    togglePinnedFile("y/z.png");
    expect(files()).toEqual(["x.pdf", "w.txt"]);
  });

  it("never holds the same file twice", () => {
    data.set("pinned-files", JSON.stringify(["dup.pdf", "dup.pdf"])); // written by hand or an older build
    togglePinnedFile("dup.pdf");
    expect(files()).toEqual([]);
    togglePinnedFile("dup.pdf");
    togglePinnedFile("other.pdf");
    togglePinnedFile("dup.pdf");
    togglePinnedFile("dup.pdf");
    expect(files()).toEqual(["other.pdf", "dup.pdf"]);
  });

  it(`keeps at most ${PIN_LIMIT}, dropping the oldest`, () => {
    for (let i = 0; i < PIN_LIMIT + 3; i++) togglePinnedFile(`file-${i}.pdf`);
    expect(files()).toHaveLength(PIN_LIMIT);
    expect(files()[0]).toBe("file-3.pdf");
    expect(files().at(-1)).toBe(`file-${PIN_LIMIT + 2}.pdf`);
  });

  it("reads at most the limit from an over-long stored list", () => {
    data.set("pinned-files", JSON.stringify(Array.from({ length: PIN_LIMIT * 2 }, (_, i) => `f${i}.pdf`)));
    expect(files()).toHaveLength(PIN_LIMIT);
  });

  it("keeps names with spaces, unicode and deep folders as they are", () => {
    const odd = ["a b/c d.pdf", "dossier/résumé ✓.pdf", "日本/書類.png", "1/2/3/4/5/6/7.txt"];
    for (const p of odd) togglePinnedFile(p);
    expect(files()).toEqual(odd);
  });

  it("ignores stored text that is not a list of paths", () => {
    for (const bad of ["{not json", '{"a":1}', '"just a string"', "null", "42"]) {
      data.set("pinned-files", bad);
      expect(files()).toEqual([]);
    }
    data.set("pinned-files", JSON.stringify(["ok.pdf", 3, null, { p: 1 }]));
    expect(files()).toEqual(["ok.pdf"]);
    togglePinnedFile("new.pdf"); // a write repairs the stored list
    expect(JSON.parse(data.get("pinned-files")!)).toEqual(["ok.pdf", "new.pdf"]);
  });

  it("forgets a file no longer in the repository, and leaves storage alone when it was not pinned", () => {
    togglePinnedFile("keep.pdf");
    togglePinnedFile("gone.pdf");
    forgetPinnedFile("gone.pdf");
    expect(files()).toEqual(["keep.pdf"]);
    const before = data.get("pinned-files");
    forgetPinnedFile("never-pinned.pdf");
    expect(data.get("pinned-files")).toBe(before);
  });

  it("is kept apart from pinned folders", () => {
    togglePin("papers");
    togglePinnedFile("papers");
    expect(pins()).toEqual(["papers"]);
    expect(files()).toEqual(["papers"]);
    togglePinnedFile("papers");
    expect(pins()).toEqual(["papers"]);
  });

  it("clears only its own key, as sign-out does", () => {
    togglePin("papers");
    togglePinnedFile("papers/a.pdf");
    data.set("recent-files", JSON.stringify(["papers/a.pdf"]));
    clearPinnedFiles();
    expect(data.has("pinned-files")).toBe(false);
    expect(files()).toEqual([]);
    expect(pins()).toEqual(["papers"]);
    expect(data.has("recent-files")).toBe(true);
  });

  it("carries on when storage is unavailable or full", () => {
    globalThis.localStorage = {
      getItem: () => null,
      setItem: () => {
        throw new DOMException("full", "QuotaExceededError");
      },
      removeItem: () => {
        throw new DOMException("blocked", "SecurityError");
      },
    } as unknown as Storage;
    expect(() => togglePinnedFile("x.pdf")).not.toThrow();
    expect(() => clearPinnedFiles()).not.toThrow();
    // @ts-expect-error simulate a browser with storage blocked
    delete globalThis.localStorage;
    expect(() => togglePinnedFile("x.pdf")).not.toThrow();
    expect(() => forgetPinnedFile("x.pdf")).not.toThrow();
    expect(files()).toEqual([]);
  });
});
