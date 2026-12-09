/**
 * A short list of paths kept only in this browser's localStorage: nothing is sent anywhere. Safe for client
 * code; every function is a no-op where storage is unavailable. Used by `recent.ts` and `pins.ts`.
 */
function storage(): Storage | null {
  try {
    return typeof localStorage === "undefined" ? null : localStorage;
  } catch {
    return null; // storage blocked by the browser
  }
}

export function storedList(key: string, limit: number) {
  const change = `${key}-change`;

  /** The stored list as raw text: a stable value for useSyncExternalStore. */
  const snapshot = (): string => storage()?.getItem(key) ?? "[]";

  const parse = (raw: string): string[] => {
    try {
      const value: unknown = JSON.parse(raw);
      return Array.isArray(value) ? value.filter((p): p is string => typeof p === "string").slice(0, limit) : [];
    } catch {
      return [];
    }
  };

  const read = () => parse(snapshot());

  const write = (paths: string[]) => {
    try {
      storage()?.setItem(key, JSON.stringify(paths.slice(0, limit)));
    } catch {
      // full or blocked: the list is a convenience, so carry on without it
    }
    globalThis.dispatchEvent?.(new Event(change));
  };

  const clear = () => {
    try {
      storage()?.removeItem(key);
    } catch {
      // nothing to clear
    }
    globalThis.dispatchEvent?.(new Event(change));
  };

  /** Calls back when the list changes in this tab or another. */
  const subscribe = (callback: () => void): (() => void) => {
    const onStorage = (e: StorageEvent) => e.key === key && callback();
    window.addEventListener(change, callback);
    window.addEventListener("storage", onStorage);
    return () => {
      window.removeEventListener(change, callback);
      window.removeEventListener("storage", onStorage);
    };
  };

  return { snapshot, parse, read, write, clear, subscribe };
}
