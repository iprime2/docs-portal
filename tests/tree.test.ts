import { describe, expect, it } from "vitest";
import { ancestorFolders, asSort, baseName, buildTree, formatAge, recentChanges, neighbours, countFolders, folderExists, formatSize, listFolder, searchFiles, sortFiles, subfolderStats, type Sort, type TreeNode } from "@/lib/tree";

const files = [
  { path: "readme.txt", size: 10 },
  { path: "alpha/file 10.pdf", size: 1 },
  { path: "alpha/file 2.pdf", size: 1 },
  { path: "alpha/beta/deep.png", size: 1 },
  { path: "Gamma/photo.jpg", size: 1 },
  { path: "alphabet.txt", size: 1 },
];

describe("listFolder", () => {
  it("lists the root", () => {
    const l = listFolder(files, "");
    expect(l.folders).toEqual(["alpha", "Gamma"]);
    expect(l.files.map((f) => f.path)).toEqual(["alphabet.txt", "readme.txt"]);
  });

  it("lists a subfolder in natural order", () => {
    const l = listFolder(files, "alpha");
    expect(l.folders).toEqual(["beta"]);
    expect(l.files.map((f) => f.path)).toEqual(["alpha/file 2.pdf", "alpha/file 10.pdf"]);
  });

  it("does not treat a name prefix as a folder", () => {
    expect(listFolder(files, "alph")).toEqual({ folders: [], files: [] });
    expect(folderExists(files, "alph")).toBe(false);
    expect(folderExists(files, "alpha/beta")).toBe(true);
    expect(folderExists(files, "")).toBe(true);
  });
});

describe("searchFiles", () => {
  it("matches every word in the path, ignoring case", () => {
    expect(searchFiles(files, "ALPHA pdf").map((f) => f.path)).toEqual(["alpha/file 10.pdf", "alpha/file 2.pdf"]);
    expect(searchFiles(files, "gamma").map((f) => f.path)).toEqual(["Gamma/photo.jpg"]);
  });

  it("returns nothing for a blank query and caps results", () => {
    expect(searchFiles(files, "   ")).toEqual([]);
    expect(searchFiles(files, "a", 2)).toHaveLength(2);
  });

  it("filters by type, with or without words", () => {
    expect(searchFiles(files, "", 100, "image").map((f) => f.path)).toEqual(["alpha/beta/deep.png", "Gamma/photo.jpg"]);
    expect(searchFiles(files, "file 2", 100, "pdf").map((f) => f.path)).toEqual(["alpha/file 2.pdf"]);
    expect(searchFiles(files, "alpha", 100, "image").map((f) => f.path)).toEqual(["alpha/beta/deep.png"]);
    expect(searchFiles(files, "gamma", 100, "pdf")).toEqual([]);
  });
});

describe("formatSize", () => {
  it("formats bytes, KB and MB", () => {
    expect(formatSize(512)).toBe("512 B");
    expect(formatSize(2048)).toBe("2 KB");
    expect(formatSize(32 * 1024 * 1024)).toBe("32.0 MB");
    expect(formatSize(1023.9 * 1024 * 1024)).toBe("1023.9 MB");
    expect(formatSize(1.5 * 1024 ** 3)).toBe("1.5 GB");
  });
});

describe("countFolders and subfolderStats", () => {
  it("counts folders at every depth", () => {
    expect(countFolders(files)).toBe(3); // alpha, alpha/beta, Gamma
    expect(countFolders([{ path: "top.txt", size: 1 }])).toBe(0);
  });

  it("sums files below each direct subfolder", () => {
    const sized = [
      { path: "a/x.pdf", size: 10 },
      { path: "a/b/y.pdf", size: 5 },
      { path: "c/z.png", size: 7 },
      { path: "root.txt", size: 100 },
      { path: "ab/w.txt", size: 1 },
    ];
    expect(Object.fromEntries(subfolderStats(sized, ""))).toEqual({ a: { count: 2, size: 15 }, c: { count: 1, size: 7 }, ab: { count: 1, size: 1 } });
    expect(Object.fromEntries(subfolderStats(sized, "a"))).toEqual({ b: { count: 1, size: 5 } });
    expect(subfolderStats(sized, "c").size).toBe(0);
  });
});

describe("buildTree", () => {
  const shape = (nodes: TreeNode[]): unknown[] => nodes.map((n) => (n.children ? { [n.path]: shape(n.children) } : n.path));

  it("nests files under their folders, folders first, in natural order", () => {
    expect(shape(buildTree(files))).toEqual([
      { alpha: [{ "alpha/beta": ["alpha/beta/deep.png"] }, "alpha/file 2.pdf", "alpha/file 10.pdf"] },
      { Gamma: ["Gamma/photo.jpg"] },
      "alphabet.txt",
      "readme.txt",
    ]);
  });

  it("names each node by its last part", () => {
    const beta = buildTree(files)[0].children![0];
    expect([beta.name, beta.path]).toEqual(["beta", "alpha/beta"]);
  });

  it("is empty for no files", () => {
    expect(buildTree([])).toEqual([]);
  });
});

describe("ancestorFolders", () => {
  it("lists the folders above a file, outermost first", () => {
    expect(ancestorFolders("a/b/c.pdf")).toEqual(["a", "a/b"]);
    expect(ancestorFolders("top.pdf")).toEqual([]);
  });
});

describe("neighbours", () => {
  it("finds the files before and after, in natural order, within the folder only", () => {
    expect(neighbours(files, "alpha/file 2.pdf")).toEqual({ prev: undefined, next: "alpha/file 10.pdf", index: 0, count: 2 });
    expect(neighbours(files, "alpha/file 10.pdf")).toEqual({ prev: "alpha/file 2.pdf", next: undefined, index: 1, count: 2 });
  });

  it("works at the root", () => {
    expect(neighbours(files, "readme.txt")).toEqual({ prev: "alphabet.txt", next: undefined, index: 1, count: 2 });
  });

  it("is null for a file that is not listed", () => {
    expect(neighbours(files, "alpha/missing.pdf")).toBeNull();
  });
});

describe("sortFiles", () => {
  const list = [
    { path: "d/notes", size: 5 },
    { path: "d/b 10.pdf", size: 30 },
    { path: "d/b 2.PDF", size: 30 },
    { path: "d/a.png", size: 100 },
    { path: "d/c.docx", size: 1 },
  ];
  const names = (sort: Sort) => sortFiles(list, sort).map((f) => baseName(f.path));

  it("sorts by name in natural order", () => {
    expect(names("name")).toEqual(["a.png", "b 2.PDF", "b 10.pdf", "c.docx", "notes"]);
  });

  it("sorts by size, largest first, ties by name", () => {
    expect(names("size")).toEqual(["a.png", "b 2.PDF", "b 10.pdf", "notes", "c.docx"]);
  });

  it("sorts by type ignoring case, then name, files without an extension last", () => {
    expect(names("type")).toEqual(["c.docx", "b 2.PDF", "b 10.pdf", "a.png", "notes"]);
  });

  it("does not change the list it is given", () => {
    const before = list.map((f) => f.path);
    sortFiles(list, "size");
    expect(list.map((f) => f.path)).toEqual(before);
  });
});

describe("asSort", () => {
  it("keeps known values and maps anything else to name", () => {
    expect(asSort("size")).toBe("size");
    expect(asSort("type")).toBe("type");
    expect(asSort("name")).toBe("name");
    for (const v of ["", "SIZE", "date", undefined, null, ["size"], "__proto__"]) expect(asSort(v)).toBe("name");
  });
});

describe("recentChanges", () => {
  const listed = [
    { path: "a/one.pdf", size: 1 },
    { path: "a/two.pdf", size: 1 },
    { path: "b/three.png", size: 1 },
    { path: "four.txt", size: 1 },
  ];

  it("lists files newest first, each once with its latest date", () => {
    const commits = [
      { date: "2026-03-02T10:00:00Z", paths: ["a/two.pdf", "a/one.pdf"] },
      { date: "2026-03-01T10:00:00Z", paths: ["a/one.pdf", "b/three.png"] },
    ];
    expect(recentChanges(commits, listed)).toEqual([
      { path: "a/two.pdf", date: "2026-03-02T10:00:00Z" },
      { path: "a/one.pdf", date: "2026-03-02T10:00:00Z" },
      { path: "b/three.png", date: "2026-03-01T10:00:00Z" },
    ]);
  });

  it("orders commits by date even when given out of order", () => {
    const commits = [
      { date: "2026-03-01T10:00:00Z", paths: ["four.txt"] },
      { date: "2026-03-05T10:00:00Z", paths: ["a/one.pdf"] },
    ];
    expect(recentChanges(commits, listed).map((c) => c.path)).toEqual(["a/one.pdf", "four.txt"]);
  });

  it("drops paths not in the listing: removed, renamed away or denied", () => {
    const commits = [{ date: "2026-03-02T10:00:00Z", paths: ["gone.pdf", ".hidden", "a/one.pdf", "a"] }];
    expect(recentChanges(commits, listed).map((c) => c.path)).toEqual(["a/one.pdf"]);
  });

  it("stops at the limit", () => {
    const commits = [{ date: "2026-03-02T10:00:00Z", paths: listed.map((f) => f.path) }];
    expect(recentChanges(commits, listed, 2)).toHaveLength(2);
    expect(recentChanges([], listed)).toEqual([]);
  });
});

describe("formatAge", () => {
  const now = Date.parse("2026-06-15T12:00:00Z");
  it.each([
    ["2026-06-15T11:59:40Z", "just now"],
    ["2026-06-15T12:00:30Z", "just now"],
    ["2026-06-15T11:55:00Z", "5 min ago"],
    ["2026-06-15T09:00:00Z", "3 h ago"],
    ["2026-06-14T09:00:00Z", "yesterday"],
    ["2026-06-12T12:00:00Z", "3 days ago"],
    ["2026-03-04T12:00:00Z", "4 Mar"],
    ["2025-12-31T12:00:00Z", "31 Dec 2025"],
    ["not a date", ""],
  ])("%s is %s", (date, label) => {
    expect(formatAge(date, now)).toBe(label);
  });
});
