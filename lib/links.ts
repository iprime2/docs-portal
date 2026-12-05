// Safe for client and server code.
export const browseHref = (dir: string) => (dir ? `/browse?dir=${encodeURIComponent(dir)}` : "/browse");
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
