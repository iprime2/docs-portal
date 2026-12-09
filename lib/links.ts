// Safe for client and server code.
/** A folder ("" is the root), with its files' sort order when it is not the default. */
export const browseHref = (dir: string, sort = "name") => {
  const qs = [dir && `dir=${encodeURIComponent(dir)}`, sort !== "name" && `sort=${encodeURIComponent(sort)}`].filter(Boolean).join("&");
  return qs ? `/browse?${qs}` : "/browse";
};
export const downloadHref = (path: string) => `/api/download?path=${encodeURIComponent(path)}`;
export const previewHref = (path: string) => `/preview?path=${encodeURIComponent(path)}`;
export const parentDir = (path: string) => path.slice(0, Math.max(0, path.lastIndexOf("/")));
/** Search by words, by type, or both; with neither it is the home page. */
export const searchHref = (query: string, type: string | null) => {
  const params = new URLSearchParams();
  if (query) params.set("q", query);
  if (type) params.set("type", type);
  const qs = params.toString();
  return qs ? `/browse?${qs}` : "/browse";
};
/** A link from inside a document, kept only if it is an absolute http(s) URL; anything else is shown as text. */
export function safeHref(href: string | null | undefined): string | undefined {
  try {
    const url = new URL(href ?? "");
    return url.protocol === "https:" || url.protocol === "http:" ? url.href : undefined;
  } catch {
    return undefined;
  }
}
