// Pure helpers for "Merge into one PDF". Safe for client code.

export const MERGE_NAME = "merged.pdf";
/** Every page is held as a JPEG until the PDF is written: about 0.1 to 0.5 MB each, so 200 pages fit a phone. */
export const MAX_MERGE_PAGES = 200;
/** The files picked are read into memory too. */
export const MAX_MERGE_BYTES = 200 * 1024 * 1024;

export type MergeKind = "pdf" | "image";

/** What a picked file becomes: a PDF's pages, one image page, or nothing (not mergeable). */
export function mergeKind(file: { name: string; type: string }): MergeKind | null {
  if (file.type === "application/pdf" || (!file.type && /\.pdf$/i.test(file.name))) return "pdf";
  if (file.type.startsWith("image/")) return "image";
  return null;
}

/** A copy of `list` with the item at `from` moved to `to`; out-of-range moves change nothing. */
export function move<T>(list: readonly T[], from: number, to: number): T[] {
  const out = [...list];
  if (from < 0 || from >= list.length || to < 0 || to >= list.length) return out;
  out.splice(to, 0, ...out.splice(from, 1));
  return out;
}

/**
 * Adds picked files after the ones already listed, skipping those that cannot be merged and stopping
 * before the total size passes MAX_MERGE_BYTES. Returns a message for what was left out, if anything.
 */
export function addToMerge<T extends { name: string; type: string; size: number }>(
  list: readonly T[],
  picked: readonly T[],
): { list: T[]; error: string | null } {
  const out = [...list];
  let total = list.reduce((s, f) => s + f.size, 0);
  const unsupported: string[] = [];
  let tooBig = false;
  for (const f of picked) {
    if (!mergeKind(f)) unsupported.push(f.name);
    else if (total + f.size > MAX_MERGE_BYTES) tooBig = true;
    else {
      out.push(f);
      total += f.size;
    }
  }
  const errors = [
    unsupported.length && `Only PDFs and images can be merged: left out ${unsupported.join(", ")}.`,
    tooBig && `Left out files past ${MAX_MERGE_BYTES / 1024 / 1024} MB in all, too much for this device.`,
  ].filter(Boolean);
  return { list: out, error: errors.length ? errors.join(" ") : null };
}

/** Refuses a merge that would have too many pages, before any is drawn. */
export function checkPageCount(total: number): void {
  if (total > MAX_MERGE_PAGES) {
    throw new Error(`These files have ${total} pages; up to ${MAX_MERGE_PAGES} can be merged at once.`);
  }
}
