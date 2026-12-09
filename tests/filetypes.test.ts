import { describe, expect, it } from "vitest";
import { asFilter, fileGroup, mimeType, previewKind } from "@/lib/filetypes";
import { browseHref, downloadHref, parentDir, previewHref, searchHref } from "@/lib/links";

describe("previewKind", () => {
  it.each([
    ["a/report.PDF", "pdf"],
    ["photo.jpeg", "image"],
    ["x/y/scan.Png", "image"],
    ["notes.txt", "text"],
    ["readme.MD", "markdown"],
    ["list.csv", "csv"],
    ["list.tsv", "tsv"],
    ["sheet.xlsx", "xlsx"],
    ["letter.docx", "docx"],
    ["old.doc", null],
    ["old.xls", null],
    ["archive.zip", null],
    ["README", null],
    [".pdf", null],
    ["folder.pdf/file", null],
  ])("%s → %s", (path, kind) => expect(previewKind(path)).toBe(kind));
});

describe("mimeType", () => {
  it("maps previewable types and falls back to octet-stream", () => {
    expect(mimeType("a.pdf")).toBe("application/pdf");
    expect(mimeType("a.JPG")).toBe("image/jpeg");
    expect(mimeType("a.docx")).toBe("application/vnd.openxmlformats-officedocument.wordprocessingml.document");
    expect(mimeType("a.doc")).toBe("application/octet-stream");
  });
});

describe("links", () => {
  it("encodes paths so any name survives the URL", () => {
    expect(downloadHref("a b/c&d#1.pdf")).toBe("/api/download?path=a%20b%2Fc%26d%231.pdf");
    expect(previewHref("x/y.png")).toBe("/preview?path=x%2Fy.png");
    expect(browseHref("")).toBe("/browse");
    expect(browseHref("a/b c")).toBe("/browse?dir=a%2Fb%20c");
    expect(browseHref("a/b c", "size")).toBe("/browse?dir=a%2Fb%20c&sort=size");
    expect(browseHref("", "type")).toBe("/browse?sort=type");
    expect(browseHref("a", "name")).toBe("/browse?dir=a");
  });

  it("finds the parent folder", () => {
    expect(parentDir("a/b/c.pdf")).toBe("a/b");
    expect(parentDir("c.pdf")).toBe("");
  });
});

describe("fileGroup and asFilter", () => {
  it("groups by extension, ignoring case", () => {
    expect(fileGroup("a/b/Scan.PDF")).toBe("pdf");
    expect(fileGroup("photo.heic")).toBe("image");
    expect(fileGroup("notes.docx")).toBe("doc");
    expect(fileGroup("budget.xlsx")).toBe("sheet");
    expect(fileGroup("backup.zip")).toBe("archive");
    expect(fileGroup("no-extension")).toBe("other");
    expect(fileGroup(".hidden")).toBe("other");
    expect(fileGroup("x.constructor")).toBe("other");
    expect(fileGroup("x.__proto__")).toBe("other");
    expect(fileGroup("x.toString")).toBe("other");
  });

  it("accepts only the offered filters", () => {
    expect(asFilter("pdf")).toBe("pdf");
    expect(asFilter("archive")).toBeNull();
    expect(asFilter("PDF")).toBeNull();
    expect(asFilter("__proto__")).toBeNull();
    expect(asFilter("")).toBeNull();
  });
});

describe("searchHref", () => {
  it("keeps only the parts that are set and encodes them", () => {
    expect(searchHref("", null)).toBe("/browse");
    expect(searchHref("red apple", null)).toBe("/browse?q=red+apple");
    expect(searchHref("", "pdf")).toBe("/browse?type=pdf");
    expect(searchHref("a&b", "image")).toBe("/browse?q=a%26b&type=image");
  });
});
