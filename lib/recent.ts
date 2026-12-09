/**
 * The files the owner opened last, newest first, kept only in this browser's localStorage: nothing is sent
 * anywhere. Sign-out clears it. Safe for client code; every function is a no-op where storage is unavailable.
 */
const KEY = "recent-files";
const CHANGE = "recent-files-change";
export const RECENT_LIMIT = 8;

function storage(): Storage | null {
  try {
    return typeof localStorage === "undefined" ? null : localStorage;
  } catch {
    return null; // storage blocked by the browser
  }
}

/** The stored list as raw text: a stable value for useSyncExternalStore. */
export function recentSnapshot(): string {
  return storage()?.getItem(KEY) ?? "[]";
}

export function parseRecent(raw: string): string[] {
  try {
    const value: unknown = JSON.parse(raw);
    return Array.isArray(value) ? value.filter((p): p is string => typeof p === "string").slice(0, RECENT_LIMIT) : [];
  } catch {
    return [];
  }
}

function write(paths: string[]) {
  try {
    storage()?.setItem(KEY, JSON.stringify(paths));
  } catch {
    // full or blocked: the list is a convenience, so carry on without it
  }
  globalThis.dispatchEvent?.(new Event(CHANGE));
}

export function rememberRecent(path: string) {
  const paths = parseRecent(recentSnapshot()).filter((p) => p !== path);
  write([path, ...paths].slice(0, RECENT_LIMIT));
}

export function forgetRecent(path: string) {
  const paths = parseRecent(recentSnapshot());
  if (paths.includes(path)) write(paths.filter((p) => p !== path));
}

export function clearRecent() {
  try {
    storage()?.removeItem(KEY);
  } catch {
    // nothing to clear
  }
  globalThis.dispatchEvent?.(new Event(CHANGE));
}

/** Calls back when the list changes in this tab or another. */
export function subscribeRecent(callback: () => void): () => void {
  const onStorage = (e: StorageEvent) => e.key === KEY && callback();
  window.addEventListener(CHANGE, callback);
  window.addEventListener("storage", onStorage);
  return () => {
    window.removeEventListener(CHANGE, callback);
    window.removeEventListener("storage", onStorage);
  };
}
