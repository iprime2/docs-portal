/**
 * Paths that are never listed or served, whatever DENY_PATTERNS says. Hidden files and folders
 * (".env", ".git...", ".DS_Store") and names that suggest credentials.
 */
export const DEFAULT_DENY = [
  ".*",
  "*secret*",
  "*password*",
  "*credential*",
  "*recovery*code*",
  "*.pem",
  "*.key",
  "*.p12",
  "*.pfx",
];

/** Defaults plus DENY_PATTERNS (comma- or newline-separated globs), kept out of the repository. */
export function denyPatterns(extra = process.env.DENY_PATTERNS): string[] {
  const custom = (extra ?? "")
    .split(/[\n,]/)
    .map((p) => p.trim())
    .filter(Boolean);
  return [...DEFAULT_DENY, ...custom];
}

function globToRegExp(glob: string): RegExp {
  let re = "";
  for (let i = 0; i < glob.length; i++) {
    const c = glob[i];
    if (c === "*" && glob[i + 1] === "*") {
      re += ".*";
      i++;
    } else if (c === "*") re += "[^/]*";
    else if (c === "?") re += "[^/]";
    else re += c.replace(/[.+^${}()|[\]\\]/g, "\\$&");
  }
  return new RegExp(`^${re}$`, "i");
}

/**
 * Returns a test for denied paths. Leading and trailing "/" are ignored. A pattern without "/" is matched
 * against every folder and file name in the path, so a denied folder name hides everything in it. A pattern
 * with "/" is matched against the path and each of its parent folders, so it denies the matching file or
 * folder and everything inside it: "private/*" and "private/**" both hide all of "private/".
 * Matching ignores case.
 */
export function makeDenyMatcher(patterns: string[]): (path: string) => boolean {
  const rules = patterns
    .map((p) => p.trim().replace(/^\/+|\/+$/g, ""))
    .filter(Boolean)
    .map((p) => ({ re: globToRegExp(p), whole: p.includes("/") }));
  return (path) => {
    const names = path.split("/");
    const prefixes = names.map((_, i) => names.slice(0, i + 1).join("/"));
    return rules.some(({ re, whole }) => (whole ? prefixes : names).some((n) => re.test(n)));
  };
}

/** A repository-relative file path: no leading slash, no empty, "." or ".." segments, no NUL or backslash. */
export function isSafePath(path: unknown): path is string {
  return (
    typeof path === "string" &&
    path.length > 0 &&
    path.length <= 1024 &&
    !/[\0\\]/.test(path) &&
    path.split("/").every((s) => s !== "" && s !== "." && s !== "..")
  );
}
