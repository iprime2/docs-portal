import { describe, expect, it } from "vitest";
import { storageReport, wholePercents } from "@/lib/storage";

// Made-up files only.
const files = [
  { path: "letters/one.pdf", size: 600 },
  { path: "letters/two.pdf", size: 400 },
  { path: "photos/beach.jpg", size: 300 },
  { path: "photos/old/hill.png", size: 200 },
  { path: "notes.txt", size: 50 },
  { path: "sheets/budget.xlsx", size: 150 },
  { path: "backup.zip", size: 250 },
  { path: "misc/thing.bin", size: 50 },
];
const sum = (xs: number[]) => xs.reduce((a, b) => a + b, 0);

describe("wholePercents", () => {
  it("adds up to exactly 100", () => {
    expect(wholePercents([1, 1, 1])).toEqual([34, 33, 33]);
    expect(sum(wholePercents([1, 1, 1]))).toBe(100);
    expect(wholePercents([2, 1])).toEqual([67, 33]);
    expect(wholePercents([1])).toEqual([100]);
  });

  it("gives leftover points to the largest remainders, ties to the earlier value", () => {
    expect(wholePercents([1, 2, 3])).toEqual([17, 33, 50]); // 16.67, 33.33, 50
    expect(wholePercents([1, 1, 1, 1, 1, 1])).toEqual([17, 17, 17, 17, 16, 16]);
  });

  it("is all zero when there is nothing to share", () => {
    expect(wholePercents([])).toEqual([]);
    expect(wholePercents([0, 0])).toEqual([0, 0]);
  });

  it("still adds up to 100 for many uneven or very large values", () => {
    const values = Array.from({ length: 50 }, (_, i) => (i * 7919) % 1013 + 1);
    expect(sum(wholePercents(values))).toBe(100);
    const huge = [Number.MAX_SAFE_INTEGER / 4, Number.MAX_SAFE_INTEGER / 4, 1];
    const p = wholePercents(huge);
    expect(sum(p)).toBe(100);
    expect(p).toEqual([50, 50, 0]);
  });
});

describe("storageReport", () => {
  const report = storageReport(files);

  it("totals every listed file", () => {
    expect(report.count).toBe(8);
    expect(report.size).toBe(2000);
  });

  it("totals each type, largest first, with shares that add up to 100", () => {
    expect(report.types).toEqual([
      { group: "pdf", label: "PDFs", count: 2, size: 1000, percent: 50 },
      { group: "image", label: "Images", count: 2, size: 500, percent: 25 },
      { group: "archive", label: "Archives", count: 1, size: 250, percent: 13 }, // 12.5: four equal remainders, the
      { group: "sheet", label: "Sheets", count: 1, size: 150, percent: 8 }, // 7.5   two leftover points go to the first two
      { group: "doc", label: "Documents", count: 1, size: 50, percent: 2 }, // 2.5
      { group: "other", label: "Other", count: 1, size: 50, percent: 2 },
    ]);
    expect(sum(report.types.map((t) => t.percent))).toBe(100);
  });

  it("orders types of equal size by count, then in a fixed order", () => {
    const r = storageReport([
      { path: "a.bin", size: 10 },
      { path: "b.png", size: 5 },
      { path: "c.png", size: 5 },
      { path: "d.pdf", size: 10 },
    ]);
    expect(r.types.map((t) => t.group)).toEqual(["image", "pdf", "other"]);
  });

  it("leaves out types with no files", () => {
    const r = storageReport([{ path: "a.pdf", size: 3 }]);
    expect(r.types).toEqual([{ group: "pdf", label: "PDFs", count: 1, size: 3, percent: 100 }]);
  });

  it("lists the biggest files, largest first, ties by path", () => {
    const r = storageReport([
      { path: "b/x.pdf", size: 5 },
      { path: "a/x.pdf", size: 5 },
      { path: "c.pdf", size: 9 },
      { path: "file 10.txt", size: 1 },
      { path: "file 2.txt", size: 1 },
    ]);
    expect(r.biggest.map((f) => f.path)).toEqual(["c.pdf", "a/x.pdf", "b/x.pdf", "file 2.txt", "file 10.txt"]);
  });

  it("keeps only the top 20 files and top 10 folders by default", () => {
    const many = Array.from({ length: 30 }, (_, i) => ({ path: `f${i}/doc.pdf`, size: i }));
    const r = storageReport(many);
    expect(r.biggest).toHaveLength(20);
    expect(r.biggest[0]).toEqual({ path: "f29/doc.pdf", size: 29 });
    expect(r.biggest.at(-1)).toEqual({ path: "f10/doc.pdf", size: 10 });
    expect(r.folders).toHaveLength(10);
    expect(r.folders[0]).toEqual({ path: "f29", count: 1, size: 29 });
    expect(storageReport(many, 3, 2).biggest).toHaveLength(3);
    expect(storageReport(many, 3, 2).folders).toHaveLength(2);
  });

  it("does not change the input order", () => {
    const copy = files.map((f) => ({ ...f }));
    storageReport(copy);
    expect(copy).toEqual(files);
  });

  it("sizes folders at any depth, counting everything below them", () => {
    expect(report.folders).toEqual([
      { path: "letters", count: 2, size: 1000 },
      { path: "photos", count: 2, size: 500 },
      { path: "photos/old", count: 1, size: 200 },
      { path: "sheets", count: 1, size: 150 },
      { path: "misc", count: 1, size: 50 },
    ]);
  });

  it("does not take a name prefix for a folder", () => {
    const r = storageReport([
      { path: "ab/x.pdf", size: 1 },
      { path: "abc/y.pdf", size: 2 },
    ]);
    expect(r.folders).toEqual([
      { path: "abc", count: 1, size: 2 },
      { path: "ab", count: 1, size: 1 },
    ]);
  });

  it("is empty for an empty repository", () => {
    expect(storageReport([])).toEqual({ count: 0, size: 0, types: [], biggest: [], folders: [] });
  });

  it("gives zero shares when every file is empty", () => {
    const r = storageReport([
      { path: "a.pdf", size: 0 },
      { path: "b.png", size: 0 },
    ]);
    expect(r.size).toBe(0);
    expect(r.types.map((t) => [t.group, t.count, t.percent])).toEqual([
      ["pdf", 1, 0],
      ["image", 1, 0],
    ]);
  });

  it("handles unicode names and upper-case extensions", () => {
    const r = storageReport([
      { path: "Überweisungen/Ärger.PDF", size: 7 },
      { path: "写真/猫.JPG", size: 3 },
    ]);
    expect(r.types.map((t) => t.group)).toEqual(["pdf", "image"]);
    expect(r.folders.map((d) => d.path)).toEqual(["Überweisungen", "写真"]);
  });

  it("handles sizes past 4 GB in total", () => {
    const big = 3 * 1024 ** 3;
    const r = storageReport([
      { path: "a.zip", size: big },
      { path: "b.zip", size: big },
    ]);
    expect(r.size).toBe(2 * big);
    expect(r.types[0]).toMatchObject({ group: "archive", size: 2 * big, percent: 100 });
  });
});
