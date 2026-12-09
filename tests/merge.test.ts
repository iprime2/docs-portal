import { describe, expect, it } from "vitest";
import { fitWithin } from "@/lib/convert";
import { addToMerge, checkPageCount, MAX_MERGE_BYTES, MAX_MERGE_PAGES, MERGE_NAME, mergeKind, move } from "@/lib/merge";
import { fitPage } from "@/lib/pdf-writer";

const f = (name: string, type: string, size = 10) => ({ name, type, size });

describe("mergeKind", () => {
  it("takes PDFs and images only", () => {
    expect(mergeKind(f("a.pdf", "application/pdf"))).toBe("pdf");
    expect(mergeKind(f("a.PDF", ""))).toBe("pdf");
    expect(mergeKind(f("a.png", "image/png"))).toBe("image");
    expect(mergeKind(f("a.webp", "image/webp"))).toBe("image");
    expect(mergeKind(f("a.txt", "text/plain"))).toBeNull();
    expect(mergeKind(f("a.pdf", "text/plain"))).toBeNull();
  });
});

describe("move", () => {
  const list = ["a", "b", "c"];
  it("moves up and down without changing the original", () => {
    expect(move(list, 2, 1)).toEqual(["a", "c", "b"]);
    expect(move(list, 0, 1)).toEqual(["b", "a", "c"]);
    expect(move(list, 0, 2)).toEqual(["b", "c", "a"]);
    expect(list).toEqual(["a", "b", "c"]);
  });
  it("ignores moves past either end", () => {
    expect(move(list, 0, -1)).toEqual(list);
    expect(move(list, 2, 3)).toEqual(list);
  });
});

describe("addToMerge", () => {
  it("appends after the files already listed, in the order picked", () => {
    const r = addToMerge([f("one.png", "image/png")], [f("two.pdf", "application/pdf"), f("three.jpg", "image/jpeg")]);
    expect(r.list.map((x) => x.name)).toEqual(["one.png", "two.pdf", "three.jpg"]);
    expect(r.error).toBeNull();
  });
  it("leaves out other types and says which", () => {
    const r = addToMerge([], [f("notes.txt", "text/plain"), f("one.png", "image/png")]);
    expect(r.list.map((x) => x.name)).toEqual(["one.png"]);
    expect(r.error).toContain("notes.txt");
  });
  it("stops before the total size limit", () => {
    const half = MAX_MERGE_BYTES / 2;
    const r = addToMerge([f("a.pdf", "application/pdf", half)], [f("b.pdf", "application/pdf", half), f("c.png", "image/png", 1)]);
    expect(r.list.map((x) => x.name)).toEqual(["a.pdf", "b.pdf"]);
    expect(r.error).toMatch(/MB in all/);
  });
});

describe("checkPageCount", () => {
  it("allows up to the limit", () => {
    expect(() => checkPageCount(MAX_MERGE_PAGES)).not.toThrow();
    expect(() => checkPageCount(MAX_MERGE_PAGES + 1)).toThrow(`${MAX_MERGE_PAGES + 1} pages`);
  });
});

describe("merged page sizes", () => {
  it("gives an image page its shape at A4 size, from at most 3000 px", () => {
    const px = fitWithin(6000, 4000, 3000);
    expect(px).toEqual({ width: 3000, height: 2000 });
    const page = fitPage(px.width, px.height);
    expect(page.pageWidth).toBeCloseTo(841.89);
    expect(page.pageWidth / page.pageHeight).toBeCloseTo(1.5);
  });
  it("names the result", () => {
    expect(MERGE_NAME).toBe("merged.pdf");
  });
});
