import { describe, expect, it } from "vitest";
import { findDuplicates } from "@/lib/duplicates";
import type { RepoFile } from "@/lib/tree";

const A = "a".repeat(40);
const B = "b".repeat(40);
const C = "c".repeat(40);
const EMPTY = "e69de29bb2d1d6434b8b29ae775ad8c2e48c5391"; // git's id for an empty file

/** Files from [path, size, sha] triples, and the snapshot's path-to-sha map. */
function snap(entries: [string, number, string | undefined][]) {
  const files: RepoFile[] = entries.map(([path, size]) => ({ path, size }));
  const shas = new Map(entries.filter(([, , sha]) => sha).map(([path, , sha]) => [path, sha!]));
  return [files, shas] as const;
}

describe("findDuplicates", () => {
  it("finds nothing in an empty list", () => {
    expect(findDuplicates([], new Map())).toEqual({ groups: [], wasted: 0 });
  });

  it("finds nothing in a single file or in all-different files", () => {
    expect(findDuplicates(...snap([["a.pdf", 10, A]]))).toEqual({ groups: [], wasted: 0 });
    expect(findDuplicates(...snap([["a.pdf", 10, A], ["b.pdf", 10, B]])).groups).toEqual([]);
  });

  it("groups exact copies by blob id, not by name or size", () => {
    const { groups, wasted } = findDuplicates(
      ...snap([
        ["x/report.pdf", 100, A],
        ["y/report.pdf", 100, B], // same name, different bytes
        ["z/copy of report.pdf", 100, A],
      ]),
    );
    expect(groups).toEqual([{ size: 100, wasted: 100, files: [{ path: "x/report.pdf", size: 100 }, { path: "z/copy of report.pdf", size: 100 }] }]);
    expect(wasted).toBe(100);
  });

  it("counts size × (copies − 1) per group and sums the groups", () => {
    const { groups, wasted } = findDuplicates(
      ...snap([
        ["a1", 10, A], ["a2", 10, A], ["a3", 10, A], ["a4", 10, A],
        ["b1", 25, B], ["b2", 25, B],
      ]),
    );
    expect(groups.map((g) => [g.files.length, g.wasted])).toEqual([[4, 30], [2, 25]]);
    expect(wasted).toBe(55);
  });

  it("sorts groups by wasted space, largest first; ties by more copies, then by first path", () => {
    const { groups } = findDuplicates(
      ...snap([
        ["small/1", 5, C], ["small/2", 5, C],
        ["m/b1", 20, B], ["m/b2", 20, B], // 20 wasted, 2 copies
        ["z/a1", 10, A], ["z/a2", 10, A], ["z/a3", 10, A], // 20 wasted, 3 copies
        ["big/1", 1000, "d".repeat(40)], ["big/2", 1000, "d".repeat(40)],
        ["k/1", 20, "f".repeat(40)], ["k/2", 20, "f".repeat(40)], // 20 wasted, 2 copies, before "m/"
      ]),
    );
    expect(groups.map((g) => g.files[0].path)).toEqual(["big/1", "z/a1", "k/1", "m/b1", "small/1"]);
  });

  it("orders the files of a group by path, numbers naturally", () => {
    const { groups } = findDuplicates(...snap([["f/scan 10.jpg", 3, A], ["f/scan 2.jpg", 3, A], ["e/scan.jpg", 3, A]]));
    expect(groups[0].files.map((f) => f.path)).toEqual(["e/scan.jpg", "f/scan 2.jpg", "f/scan 10.jpg"]);
  });

  it("leaves out empty files, which share one id but waste nothing", () => {
    const { groups } = findDuplicates(...snap([["a/.keep", 0, EMPTY], ["b/.keep", 0, EMPTY], ["c/.keep", 0, EMPTY]]));
    expect(groups).toEqual([]);
  });

  it("leaves out files the snapshot has no id for", () => {
    expect(findDuplicates(...snap([["a", 9, undefined], ["b", 9, undefined]])).groups).toEqual([]);
    expect(findDuplicates(...snap([["a", 9, A], ["b", 9, undefined]])).groups).toEqual([]);
  });

  it("only considers the files it is given, so an unlisted (denied) copy never appears", () => {
    const [files, shas] = snap([["open/a.pdf", 7, A], ["hidden/a.pdf", 7, A]]);
    shas.set("hidden/a.pdf", A);
    expect(findDuplicates(files.slice(0, 1), shas).groups).toEqual([]);
  });

  it("keeps unicode names and very large sizes exact", () => {
    const big = 2 ** 40; // 1 TiB, still exact in a double
    const { groups, wasted } = findDuplicates(...snap([["résumé/ファイル.pdf", big, A], ["données/ファイル.pdf", big, A], ["x/ファイル.pdf", big, A]]));
    expect(groups[0].files.map((f) => f.path)).toEqual(["données/ファイル.pdf", "résumé/ファイル.pdf", "x/ファイル.pdf"]);
    expect(wasted).toBe(2 * big);
  });

  it("does not change the input list", () => {
    const [files, shas] = snap([["b", 1, A], ["a", 1, A]]);
    findDuplicates(files, shas);
    expect(files.map((f) => f.path)).toEqual(["b", "a"]);
  });
});
