import { fileGroup, type FileGroup } from "./filetypes";

export type RepoFile = { path: string; size: number };
export type Listing = { folders: string[]; files: RepoFile[] };

const collator = new Intl.Collator(undefined, { numeric: true, sensitivity: "base" });

export const baseName = (path: string) => path.slice(path.lastIndexOf("/") + 1);

/** The direct subfolders and files of `folder` ("" is the root). */
export function listFolder(files: RepoFile[], folder: string): Listing {
  const prefix = folder ? `${folder}/` : "";
  const folders = new Set<string>();
  const direct: RepoFile[] = [];
  for (const file of files) {
    if (!file.path.startsWith(prefix)) continue;
    const rest = file.path.slice(prefix.length);
    const slash = rest.indexOf("/");
    if (slash === -1) direct.push(file);
    else folders.add(rest.slice(0, slash));
  }
  return {
    folders: [...folders].sort(collator.compare),
    files: direct.sort((a, b) => collator.compare(baseName(a.path), baseName(b.path))),
  };
}

export function folderExists(files: RepoFile[], folder: string): boolean {
  return folder === "" || files.some((f) => f.path.startsWith(`${folder}/`));
}

/** The query's words, in lower case. */
export const queryWords = (query: string) => query.toLowerCase().split(/\s+/).filter(Boolean);

/** Files whose path contains every word of the query, ignoring case, and of the given type if one is given. */
export function searchFiles(files: RepoFile[], query: string, limit = 100, group: FileGroup | null = null): RepoFile[] {
  const words = queryWords(query);
  if (words.length === 0 && !group) return [];
  return files
    .filter((f) => {
      if (group && fileGroup(f.path) !== group) return false;
      const path = f.path.toLowerCase();
      return words.every((w) => path.includes(w));
    })
    .slice(0, limit);
}

export function formatSize(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(0)} KB`;
  if (bytes < 1024 ** 3) return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
  return `${(bytes / 1024 ** 3).toFixed(1)} GB`;
}

/** How many folders there are at any depth. */
export function countFolders(files: RepoFile[]): number {
  const folders = new Set<string>();
  for (const f of files) {
    for (let i = f.path.indexOf("/"); i !== -1; i = f.path.indexOf("/", i + 1)) folders.add(f.path.slice(0, i));
  }
  return folders.size;
}

/** File count and total size of each direct subfolder of `folder`, counting files at any depth below it. */
export function subfolderStats(files: RepoFile[], folder: string): Map<string, { count: number; size: number }> {
  const prefix = folder ? `${folder}/` : "";
  const stats = new Map<string, { count: number; size: number }>();
  for (const f of files) {
    if (!f.path.startsWith(prefix)) continue;
    const rest = f.path.slice(prefix.length);
    const slash = rest.indexOf("/");
    if (slash === -1) continue;
    const name = rest.slice(0, slash);
    const s = stats.get(name) ?? { count: 0, size: 0 };
    stats.set(name, { count: s.count + 1, size: s.size + f.size });
  }
  return stats;
}

export type TreeNode = { name: string; path: string; children?: TreeNode[] };

/** The files as a nested tree, folders first, each level in natural order. */
export function buildTree(files: RepoFile[]): TreeNode[] {
  const root: TreeNode = { name: "", path: "", children: [] };
  const folders = new Map<string, TreeNode>([["", root]]);
  for (const { path } of files) {
    let parent = root;
    for (let i = path.indexOf("/"); i !== -1; i = path.indexOf("/", i + 1)) {
      const dir = path.slice(0, i);
      let folder = folders.get(dir);
      if (!folder) {
        folder = { name: baseName(dir), path: dir, children: [] };
        folders.set(dir, folder);
        parent.children!.push(folder);
      }
      parent = folder;
    }
    parent.children!.push({ name: baseName(path), path });
  }
  const sort = (nodes: TreeNode[]) => {
    nodes.sort((a, b) => Number(!a.children) - Number(!b.children) || collator.compare(a.name, b.name));
    for (const n of nodes) if (n.children) sort(n.children);
  };
  sort(root.children!);
  return root.children!;
}

/** The folders that contain `path`, outermost first: "a/b/c.pdf" gives ["a", "a/b"]. */
export function ancestorFolders(path: string): string[] {
  const out: string[] = [];
  for (let i = path.indexOf("/"); i !== -1; i = path.indexOf("/", i + 1)) out.push(path.slice(0, i));
  return out;
}

export type Neighbours = { prev?: string; next?: string; index: number; count: number };

/** The files before and after `path` in its folder, in listing order; null if it is not listed. */
export function neighbours(files: RepoFile[], path: string): Neighbours | null {
  const slash = path.lastIndexOf("/");
  const siblings = listFolder(files, slash === -1 ? "" : path.slice(0, slash)).files;
  const index = siblings.findIndex((f) => f.path === path);
  if (index === -1) return null;
  return { prev: siblings[index - 1]?.path, next: siblings[index + 1]?.path, index, count: siblings.length };
}

export const SORTS = ["name", "size", "type"] as const;
export type Sort = (typeof SORTS)[number];

/** The `?sort=` value as a Sort; anything unknown or missing is "name". */
export const asSort = (value: unknown): Sort => (SORTS as readonly unknown[]).includes(value) ? (value as Sort) : "name";

const extension = (path: string) => {
  const name = baseName(path);
  const dot = name.lastIndexOf(".");
  return dot > 0 ? name.slice(dot + 1) : "";
};

/** A copy of `files` by name (natural order), size (largest first) or type (extension, files without one last), ties by name. */
export function sortFiles(files: RepoFile[], sort: Sort): RepoFile[] {
  const byName = (a: RepoFile, b: RepoFile) => collator.compare(baseName(a.path), baseName(b.path));
  const byType = (a: RepoFile, b: RepoFile) => {
    const x = extension(a.path), y = extension(b.path);
    return Number(!x) - Number(!y) || collator.compare(x, y);
  };
  const order = sort === "size" ? (a: RepoFile, b: RepoFile) => b.size - a.size : sort === "type" ? byType : () => 0;
  return [...files].sort((a, b) => order(a, b) || byName(a, b));
}

/** One commit of the documents repository: when it landed and the paths it added or changed. */
export type Commit = { date: string; paths: string[] };
export type Change = { path: string; date: string };

/**
 * The most recently added or changed files, newest first, each once with its latest date. Only files in
 * `files` (the listed, deny-filtered snapshot) are kept, so removed, renamed-away and denied paths drop out.
 */
export function recentChanges(commits: Commit[], files: RepoFile[], limit = 10): Change[] {
  const listed = new Set(files.map((f) => f.path));
  const seen = new Set<string>();
  const out: Change[] = [];
  const newestFirst = [...commits].sort((a, b) => (Date.parse(b.date) || 0) - (Date.parse(a.date) || 0));
  for (const { date, paths } of newestFirst) {
    for (const path of paths) {
      if (out.length >= limit) return out;
      if (seen.has(path) || !listed.has(path)) continue;
      seen.add(path);
      out.push({ path, date });
    }
  }
  return out;
}

/** "just now", "5 min ago", "3 h ago", "2 days ago", then "4 Mar" (with the year when it is not this one), in UTC. */
export function formatAge(date: string, now = Date.now()): string {
  const at = Date.parse(date);
  if (Number.isNaN(at)) return "";
  const minutes = Math.floor((now - at) / 60_000);
  if (minutes < 1) return "just now";
  if (minutes < 60) return `${minutes} min ago`;
  if (minutes < 24 * 60) return `${Math.floor(minutes / 60)} h ago`;
  const days = Math.floor(minutes / (24 * 60));
  if (days < 7) return days === 1 ? "yesterday" : `${days} days ago`;
  const sameYear = new Date(at).getUTCFullYear() === new Date(now).getUTCFullYear();
  return new Date(at).toLocaleDateString("en-GB", { day: "numeric", month: "short", year: sameYear ? undefined : "numeric", timeZone: "UTC" });
}
