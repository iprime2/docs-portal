/**
 * Folders the owner pinned to the home page, in the order pinned, kept only in this browser's localStorage.
 * Sign-out clears it. Safe for client code.
 */
import { storedList } from "./stored-list";

export const PIN_LIMIT = 12;
const list = storedList("pinned-folders", PIN_LIMIT);

export const pinsSnapshot = list.snapshot;
export const parsePins = list.parse;
export const clearPins = list.clear;
export const subscribePins = list.subscribe;

/** Pins the folder, or unpins it if it is pinned. Pinning past the limit drops the oldest pin. */
export function togglePin(dir: string) {
  const paths = list.read();
  list.write(paths.includes(dir) ? paths.filter((p) => p !== dir) : [...paths, dir].slice(-PIN_LIMIT));
}
