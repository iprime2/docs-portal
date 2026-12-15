/**
 * Preferences for this browser only, kept in its localStorage under one key: nothing is sent anywhere, kept on
 * the server or written to the documents repository. Every value is checked on read, so anything unknown or
 * corrupt is the default. Safe for client code; a no-op where storage is unavailable.
 */
import { clearPinsWithUndo } from "./pins";
import { clearRecentWithUndo } from "./recent";
import { removeWithUndo, storage } from "./stored-list";

export const PREFS_KEY = "device-prefs";
const CHANGE = `${PREFS_KEY}-change`;
const changed = () => globalThis.dispatchEvent?.(new Event(CHANGE));

export const THEMES = ["system", "light", "dark"] as const;
export type Theme = (typeof THEMES)[number];

/** The stored preferences as raw text: a stable value for useSyncExternalStore. */
export function prefsSnapshot(): string {
  try {
    return storage()?.getItem(PREFS_KEY) ?? "{}";
  } catch {
    return "{}";
  }
}

function parse(raw: string): Record<string, unknown> {
  try {
    const value: unknown = JSON.parse(raw);
    return value && typeof value === "object" && !Array.isArray(value) ? (value as Record<string, unknown>) : {};
  } catch {
    return {};
  }
}

/** One preference from `raw` (what is stored now by default): `fallback` unless it is one of `allowed`. */
export function pref<T>(name: string, allowed: readonly T[], fallback: T, raw = prefsSnapshot()): T {
  const all = parse(raw);
  const value = Object.hasOwn(all, name) ? all[name] : undefined;
  return allowed.includes(value as T) ? (value as T) : fallback;
}

export function setPref(name: string, value: string | number) {
  try {
    storage()?.setItem(PREFS_KEY, JSON.stringify({ ...parse(prefsSnapshot()), [name]: value }));
  } catch {
    // full or blocked: a preference is a convenience, so carry on without it
  }
  changed();
}

/** Calls back when the preferences change in this tab or another. */
export function subscribePrefs(callback: () => void): () => void {
  const onStorage = (e: StorageEvent) => (e.key === PREFS_KEY || e.key === null) && callback();
  window.addEventListener(CHANGE, callback);
  window.addEventListener("storage", onStorage);
  return () => {
    window.removeEventListener(CHANGE, callback);
    window.removeEventListener("storage", onStorage);
  };
}

export const themePref = (raw?: string): Theme => pref("theme", THEMES, "system", raw);
export const setTheme = (theme: Theme) => setPref("theme", theme);

type Root = Pick<HTMLElement, "setAttribute" | "removeAttribute">;

/** `data-theme` on <html> picks light or dark over the device's setting (app/globals.css); System removes it. */
export function applyTheme(theme: Theme, root: Root = document.documentElement) {
  if (theme === "system") root.removeAttribute("data-theme");
  else root.setAttribute("data-theme", theme);
}

/**
 * The same as applyTheme(themePref()), as a script for the page's <head> (app/layout.tsx), so a chosen theme
 * shows from the first paint. The CSP already allows Next.js's own inline scripts.
 */
export const THEME_SCRIPT = `try{var t=JSON.parse(localStorage.getItem(${JSON.stringify(PREFS_KEY)})).theme;if(t==="light"||t==="dark")document.documentElement.setAttribute("data-theme",t)}catch(e){}`;

/** Removes the preferences; the function returned puts them back. */
export const clearPrefsWithUndo = () => removeWithUndo(PREFS_KEY, changed);

/** Removes everything this app keeps in this browser: recent files, pins and preferences. Returns an Undo. */
export function clearDevice(): () => void {
  const undo = [clearRecentWithUndo(), clearPinsWithUndo(), clearPrefsWithUndo()];
  return () => undo.forEach((u) => u());
}
