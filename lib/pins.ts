/**
 * Folders and files the owner pinned to the home page, in the order pinned, kept only in this browser's
 * localStorage. Sign-out clears both. Safe for client code.
 */
import { storedList } from "./stored-list";

export const PIN_LIMIT = 12;
const folders = storedList("pinned-folders", PIN_LIMIT);
const files = storedList("pinned-files", PIN_LIMIT);

/** Pins the path, or unpins it if it is pinned. Pinning past the limit drops the oldest pin. */
function toggle(list: typeof folders, path: string) {
  const paths = list.read();
  list.write(paths.includes(path) ? paths.filter((p) => p !== path) : [...paths, path].slice(-PIN_LIMIT));
}

export const pinsSnapshot = folders.snapshot;
export const parsePins = folders.parse;
export const clearPins = folders.clear;
export const subscribePins = folders.subscribe;
export const togglePin = (dir: string) => toggle(folders, dir);

export const pinnedFilesSnapshot = files.snapshot;
export const parsePinnedFiles = files.parse;
export const clearPinnedFiles = files.clear;
export const subscribePinnedFiles = files.subscribe;
export const togglePinnedFile = (path: string) => toggle(files, path);

/** Clears pinned folders and files; the function returned puts both back. */
export function clearPinsWithUndo(): () => void {
  const undo = [folders.clearWithUndo(), files.clearWithUndo()];
  return () => undo.forEach((u) => u());
}

/** Unpins a file that is no longer in the repository. */
export function forgetPinnedFile(path: string) {
  const paths = files.read();
  if (paths.includes(path)) files.write(paths.filter((p) => p !== path));
}
