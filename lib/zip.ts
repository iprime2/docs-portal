import { zipSync, type Zippable } from "fflate";
import { downloadHref } from "./links";
import type { RepoFile } from "./tree";

/** Phones run out of memory past this: the files and the zip are both held in memory. */
export const ZIP_LIMIT_BYTES = 150 * 1024 * 1024;
const CONCURRENCY = 4;

export class ZipError extends Error {
  constructor(readonly reason: "signed-out" | "failed") {
    super(reason);
  }
}

/** Name of a file inside the zip: its path below `folder`. */
export function entryName(path: string, folder: string): string {
  return folder ? path.slice(folder.length + 1) : path;
}

export function zipFileName(folder: string): string {
  return `${folder ? folder.slice(folder.lastIndexOf("/") + 1) : "documents"}.zip`;
}

/** Fetches one file through the app's download route (which redirects to GitHub), with one retry. */
async function fetchFile(path: string, signal?: AbortSignal, fetchImpl: typeof fetch = fetch): Promise<Uint8Array> {
  for (let attempt = 0; ; attempt++) {
    try {
      const res = await fetchImpl(downloadHref(path), { signal });
      if (res.status === 401) throw new ZipError("signed-out");
      if (!res.ok) throw new ZipError("failed");
      return new Uint8Array(await res.arrayBuffer());
    } catch (err) {
      if (signal?.aborted) throw err;
      if (err instanceof ZipError && err.reason === "signed-out") throw err;
      if (attempt >= 1) throw new ZipError("failed");
    }
  }
}

/**
 * Downloads every file of `folder` (subfolders included) in the browser and packs them into one zip,
 * stored without compression: documents and photos are already compressed.
 */
export async function buildZip(
  files: RepoFile[],
  folder: string,
  onProgress: (done: number) => void = () => {},
  signal?: AbortSignal,
  fetchImpl: typeof fetch = fetch,
): Promise<Uint8Array> {
  const entries: Zippable = {};
  let next = 0;
  let done = 0;
  async function worker() {
    while (next < files.length) {
      const file = files[next++];
      entries[entryName(file.path, folder)] = await fetchFile(file.path, signal, fetchImpl);
      onProgress(++done);
    }
  }
  await Promise.all(Array.from({ length: Math.min(CONCURRENCY, files.length) }, worker));
  return zipSync(entries, { level: 0 });
}
