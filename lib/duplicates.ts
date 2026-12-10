// Safe for client and server code.
import type { RepoFile } from "./tree";

/** Files with the same bytes: `wasted` is what all but one copy take up. */
export type DuplicateGroup = { size: number; files: RepoFile[]; wasted: number };
export type Duplicates = { groups: DuplicateGroup[]; wasted: number };

const collator = new Intl.Collator(undefined, { numeric: true, sensitivity: "base" });
const byPath = (a: RepoFile, b: RepoFile) => collator.compare(a.path, b.path) || (a.path < b.path ? -1 : a.path > b.path ? 1 : 0);

/**
 * Groups `files` that are exact copies, by git blob id (`shas`, path to id: equal ids mean equal bytes).
 * Files without an id are left out, and so are empty files: they all share one id but waste nothing.
 * Groups come largest waste first (ties: more copies, then by first path); files in a group by path.
 */
export function findDuplicates(files: RepoFile[], shas: ReadonlyMap<string, string>): Duplicates {
  const bySha = new Map<string, RepoFile[]>();
  for (const file of files) {
    const sha = shas.get(file.path);
    if (!sha || file.size <= 0) continue;
    const same = bySha.get(sha);
    if (same) same.push(file);
    else bySha.set(sha, [file]);
  }
  const groups: DuplicateGroup[] = [];
  for (const same of bySha.values()) {
    if (same.length < 2) continue;
    const size = same[0].size;
    groups.push({ size, files: same.sort(byPath), wasted: size * (same.length - 1) });
  }
  groups.sort((a, b) => b.wasted - a.wasted || b.files.length - a.files.length || byPath(a.files[0], b.files[0]));
  return { groups, wasted: groups.reduce((sum, g) => sum + g.wasted, 0) };
}
