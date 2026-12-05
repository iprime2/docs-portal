import { describe, expect, it } from "vitest";
import { DEFAULT_DENY, denyPatterns, isSafePath, makeDenyMatcher } from "@/lib/paths";

describe("deny-list", () => {
  const denied = makeDenyMatcher(denyPatterns("private/**, *.bak\n notes/draft-?.txt"));

  it("denies hidden files and folders anywhere", () => {
    expect(denied(".env")).toBe(true);
    expect(denied("a/.env.local")).toBe(true);
    expect(denied(".github/workflows/x.yml")).toBe(true);
    expect(denied("a/.DS_Store")).toBe(true);
  });

  it("denies credential-like names, ignoring case", () => {
    expect(denied("keys/Server.PEM")).toBe(true);
    expect(denied("misc/my-SECRET-notes.txt")).toBe(true);
    expect(denied("misc/Recovery Codes.txt")).toBe(true);
    expect(denied("passwords/list.pdf")).toBe(true);
  });

  it("applies extra patterns from the environment", () => {
    expect(denied("private/a/b.pdf")).toBe(true);
    expect(denied("x/old.bak")).toBe(true);
    expect(denied("notes/draft-1.txt")).toBe(true);
    expect(denied("notes/draft-10.txt")).toBe(false);
  });

  it("keeps ordinary documents", () => {
    expect(denied("reports/annual report 2020.pdf")).toBe(false);
    expect(denied("photos/IMG_0001.JPG")).toBe(false);
    expect(denied("keyboard-manual.pdf")).toBe(false);
  });

  it("always includes the defaults", () => {
    expect(denyPatterns(undefined)).toEqual(DEFAULT_DENY);
    expect(denyPatterns(" , \n")).toEqual(DEFAULT_DENY);
  });

  it("hides a whole folder however its pattern is written", () => {
    for (const pattern of ["vault/*", "vault/**", "vault/", "/vault", "/vault/**", " vault "]) {
      const m = makeDenyMatcher([pattern]);
      expect(m("vault/a.pdf"), pattern).toBe(true);
      expect(m("vault/sub/deep/a.pdf"), pattern).toBe(true);
      expect(m("vaults/a.pdf"), pattern).toBe(false);
    }
  });

  it("anchors patterns with a slash at the top, and plain names anywhere", () => {
    expect(makeDenyMatcher(["a/vault"])("a/vault/x.pdf")).toBe(true);
    expect(makeDenyMatcher(["a/vault"])("b/a/vault/x.pdf")).toBe(false);
    expect(makeDenyMatcher(["vault"])("b/a/vault/x.pdf")).toBe(true);
    expect(makeDenyMatcher(["**/vault"])("b/a/vault/x.pdf")).toBe(true);
  });

  it("ignores empty patterns", () => {
    expect(makeDenyMatcher(["/", "  ", ""])("a.pdf")).toBe(false);
  });

  it("treats regex characters in patterns literally", () => {
    const m = makeDenyMatcher(["a+b(1).txt"]);
    expect(m("a+b(1).txt")).toBe(true);
    expect(m("aab1.txt")).toBe(false);
  });
});

describe("isSafePath", () => {
  it("accepts repository-relative paths", () => {
    expect(isSafePath("a.pdf")).toBe(true);
    expect(isSafePath("folder/sub folder/file (1).pdf")).toBe(true);
  });

  it.each(["", "/a.pdf", "a/../b.pdf", "../a", "./a", "a//b", "a/", "a\\b", "a\0b", "x".repeat(1025)])(
    "rejects %j",
    (p) => expect(isSafePath(p)).toBe(false),
  );

  it("rejects non-strings", () => {
    expect(isSafePath(null)).toBe(false);
    expect(isSafePath(["a"])).toBe(false);
  });
});
