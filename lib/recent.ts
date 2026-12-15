/**
 * The files the owner opened last, newest first, kept only in this browser's localStorage. Sign-out clears it.
 * Safe for client code.
 */
import { storedList } from "./stored-list";

export const RECENT_LIMIT = 8;
const list = storedList("recent-files", RECENT_LIMIT);

export const recentSnapshot = list.snapshot;
export const parseRecent = list.parse;
export const clearRecent = list.clear;
export const clearRecentWithUndo = list.clearWithUndo;
export const subscribeRecent = list.subscribe;

export function rememberRecent(path: string) {
  list.write([path, ...list.read().filter((p) => p !== path)]);
}

export function forgetRecent(path: string) {
  const paths = list.read();
  if (paths.includes(path)) list.write(paths.filter((p) => p !== path));
}
