// Safe for client and server code.
import { FILTERS, fileGroup, type FileGroup } from "./filetypes";
import type { RepoFile } from "./tree";

export type TypeShare = { group: FileGroup; label: string; count: number; size: number; percent: number };
export type FolderSize = { path: string; count: number; size: number };
export type StorageReport = { count: number; size: number; types: TypeShare[]; biggest: RepoFile[]; folders: FolderSize[] };

const LABELS: Record<FileGroup, string> = {
  ...(Object.fromEntries(FILTERS.map((f) => [f.group, f.label])) as Record<(typeof FILTERS)[number]["group"], string>),
  archive: "Archives",
  other: "Other",
};
/** Tie order between groups of equal size and count. */
const ORDER: FileGroup[] = ["pdf", "image", "doc", "sheet", "archive", "other"];

const collator = new Intl.Collator(undefined, { numeric: true, sensitivity: "base" });

/**
 * Whole percentages of `total` that add up to exactly 100 (largest remainder), or all 0 when the total is 0.
 * Ties for the leftover points go to the earlier value.
 */
export function wholePercents(values: number[]): number[] {
  const total = values.reduce((a, b) => a + b, 0);
  if (total <= 0) return values.map(() => 0);
  const exact = values.map((v) => (v * 100) / total);
  const out = exact.map(Math.floor);
  let left = 100 - out.reduce((a, b) => a + b, 0);
  const byRemainder = exact.map((e, i) => ({ i, r: e - Math.floor(e) })).sort((a, b) => b.r - a.r || a.i - b.i);
  for (const { i } of byRemainder) {
    if (left <= 0) break;
    out[i]++;
    left--;
  }
  return out;
}

/**
 * What takes the space, from the listed (deny-filtered) snapshot: totals, each file type's share by size
 * (largest first; empty types left out), the `top` largest files and the `topFolders` largest folders at
 * any depth, each counting everything below it. Ties go by name.
 */
export function storageReport(files: RepoFile[], top = 20, topFolders = 10): StorageReport {
  const groups = new Map<FileGroup, { count: number; size: number }>();
  const folders = new Map<string, { count: number; size: number }>();
  let size = 0;
  for (const f of files) {
    size += f.size;
    const g = groups.get(fileGroup(f.path)) ?? { count: 0, size: 0 };
    groups.set(fileGroup(f.path), { count: g.count + 1, size: g.size + f.size });
    for (let i = f.path.indexOf("/"); i !== -1; i = f.path.indexOf("/", i + 1)) {
      const dir = f.path.slice(0, i);
      const s = folders.get(dir) ?? { count: 0, size: 0 };
      folders.set(dir, { count: s.count + 1, size: s.size + f.size });
    }
  }

  const sorted = [...groups].sort(([a, x], [b, y]) => y.size - x.size || y.count - x.count || ORDER.indexOf(a) - ORDER.indexOf(b));
  const percents = wholePercents(sorted.map(([, s]) => s.size));
  const types = sorted.map(([group, s], i) => ({ group, label: LABELS[group], ...s, percent: percents[i] }));

  const biggest = [...files].sort((a, b) => b.size - a.size || collator.compare(a.path, b.path)).slice(0, top);
  const topDirs = [...folders]
    .map(([path, s]) => ({ path, ...s }))
    .sort((a, b) => b.size - a.size || collator.compare(a.path, b.path))
    .slice(0, topFolders);

  return { count: files.length, size, types, biggest, folders: topDirs };
}
