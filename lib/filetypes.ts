export type PreviewKind = "pdf" | "image" | "text";

const TYPES: Record<string, { kind: PreviewKind; mime: string }> = {
  pdf: { kind: "pdf", mime: "application/pdf" },
  jpg: { kind: "image", mime: "image/jpeg" },
  jpeg: { kind: "image", mime: "image/jpeg" },
  png: { kind: "image", mime: "image/png" },
  gif: { kind: "image", mime: "image/gif" },
  webp: { kind: "image", mime: "image/webp" },
  heic: { kind: "image", mime: "image/heic" }, // shows in Safari only; other browsers fall back to download
  txt: { kind: "text", mime: "text/plain" },
  md: { kind: "text", mime: "text/plain" },
  csv: { kind: "text", mime: "text/plain" },
};

/** Text previews are cut off past this size. */
export const TEXT_PREVIEW_LIMIT = 1024 * 1024;

export type FileGroup = "pdf" | "image" | "doc" | "sheet" | "archive" | "other";

const GROUPS: Record<string, FileGroup> = {
  pdf: "pdf",
  jpg: "image", jpeg: "image", png: "image", gif: "image", webp: "image", heic: "image",
  txt: "doc", md: "doc", doc: "doc", docx: "doc", rtf: "doc", odt: "doc", pages: "doc",
  csv: "sheet", xls: "sheet", xlsx: "sheet", ods: "sheet", numbers: "sheet",
  zip: "archive", rar: "archive", "7z": "archive", gz: "archive",
};

/** The type filters offered when browsing; anything else in `?type=` is ignored. */
export const FILTERS = [
  { group: "pdf", label: "PDFs" },
  { group: "image", label: "Images" },
  { group: "doc", label: "Documents" },
  { group: "sheet", label: "Sheets" },
] as const satisfies readonly { group: FileGroup; label: string }[];
export type FilterGroup = (typeof FILTERS)[number]["group"];

export function asFilter(value: string): FilterGroup | null {
  return FILTERS.find((f) => f.group === value)?.group ?? null;
}

/** A broad family of file, for icons and filters. */
export function fileGroup(path: string): FileGroup {
  const ext = extension(path);
  return Object.hasOwn(GROUPS, ext) ? GROUPS[ext] : "other";
}

function extension(path: string): string {
  const name = path.slice(path.lastIndexOf("/") + 1);
  const dot = name.lastIndexOf(".");
  return dot > 0 ? name.slice(dot + 1).toLowerCase() : "";
}

/** How the app can show this file, or null if it can only be downloaded. */
export function previewKind(path: string): PreviewKind | null {
  return TYPES[extension(path)]?.kind ?? null;
}

export function mimeType(path: string): string {
  return TYPES[extension(path)]?.mime ?? "application/octet-stream";
}
