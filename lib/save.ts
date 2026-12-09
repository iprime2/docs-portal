import { downloadHref } from "./links";

/** Saves a blob as a file on the device (browser only). */
export function saveBlob(blob: Blob, name: string) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 60_000);
}

/**
 * Fetches a file's bytes in the browser, as downloads do: the download route redirects to GitHub, so the
 * bytes never pass through the app. An ended session reloads the page, which leads to sign-in.
 */
export async function fetchFile(path: string, type: string): Promise<Blob> {
  const res = await fetch(downloadHref(path));
  if (res.status === 401) location.reload();
  if (!res.ok) throw new Error(String(res.status));
  return new Blob([await res.blob()], { type });
}
