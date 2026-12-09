// Search inside small text files, in the browser. Safe for client code.
import { fileGroup, previewKind, isTextKind, type FileGroup } from "./filetypes";
import { downloadHref } from "./links";
import type { RepoFile } from "./tree";

export const CONTENT_SIZE_LIMIT = 256 * 1024;
export const CONTENT_FILE_LIMIT = 100;
const CONCURRENCY = 4;
const SNIPPET_LENGTH = 80;

/** Text files small enough to read, smallest first (then by path), leaving out `exclude` and other types. */
export function contentCandidates(files: RepoFile[], exclude: Iterable<string>, group: FileGroup | null = null, limit = CONTENT_FILE_LIMIT): RepoFile[] {
  const skip = new Set(exclude);
  return files
    .filter((f) => isTextKind(previewKind(f.path)) && f.size <= CONTENT_SIZE_LIMIT && !skip.has(f.path) && (!group || fileGroup(f.path) === group))
    .sort((a, b) => a.size - b.size || (a.path < b.path ? -1 : a.path > b.path ? 1 : 0))
    .slice(0, limit)
    .map(({ path, size }) => ({ path, size }));
}

/**
 * If the text contains every word (lower case, as from `queryWords`), ignoring case: about 80 characters
 * around the first match, whitespace collapsed, with "…" where it was cut. Otherwise null.
 */
export function matchSnippet(text: string, words: string[], length = SNIPPET_LENGTH): string | null {
  if (words.length === 0) return null;
  const flat = text.replace(/\s+/g, " ");
  const lower = flat.toLowerCase();
  const source = lower.length === flat.length ? flat : lower; // some characters change length in lower case
  let first = Infinity;
  for (const w of words) {
    const i = lower.indexOf(w);
    if (i === -1) return null;
    first = Math.min(first, i);
  }
  const start = Math.max(0, Math.min(first - Math.floor(length / 3), source.length - length));
  const end = Math.min(source.length, start + length);
  return `${start > 0 ? "…" : ""}${source.slice(start, end).trim()}${end < source.length ? "…" : ""}`;
}

export type ContentMatch = RepoFile & { snippet: string };

export class SignedOutError extends Error {}

/**
 * Reads each file through the download route (which redirects to GitHub), four at a time, and returns
 * those containing every word, in the order given. A 401 throws SignedOutError; any other failure skips
 * the file and counts it. Contents stay in memory only.
 */
export async function searchContents(
  files: RepoFile[],
  words: string[],
  { signal, onProgress, fetchImpl = fetch }: { signal?: AbortSignal; onProgress?: (done: number) => void; fetchImpl?: typeof fetch } = {},
): Promise<{ matches: ContentMatch[]; failed: number }> {
  const found: (ContentMatch | undefined)[] = [];
  let next = 0;
  let done = 0;
  let failed = 0;
  let stopped = false;
  async function worker() {
    while (!stopped && next < files.length) {
      signal?.throwIfAborted();
      const i = next++;
      const file = files[i];
      try {
        const res = await fetchImpl(downloadHref(file.path), { signal });
        if (res.status === 401) throw new SignedOutError();
        if (!res.ok) throw new Error("failed");
        const snippet = matchSnippet(await res.text(), words);
        if (snippet !== null) found[i] = { path: file.path, size: file.size, snippet };
      } catch (err) {
        if (signal?.aborted || err instanceof SignedOutError) {
          stopped = true;
          throw err;
        }
        failed++;
      }
      onProgress?.(++done);
    }
  }
  await Promise.all(Array.from({ length: Math.min(CONCURRENCY, files.length) }, worker));
  return { matches: found.filter((m) => m !== undefined), failed };
}
