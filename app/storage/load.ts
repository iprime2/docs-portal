import { requireOwner } from "@/lib/auth";
import { getSnapshot } from "@/lib/github";
import { storageReport, type StorageReport } from "@/lib/storage";

export const STORAGE_PATH = "/storage";

/** The owner's storage overview from the cached tree snapshot (no extra GitHub calls), or null if GitHub fails. */
export async function loadStorage(): Promise<StorageReport | null> {
  await requireOwner(STORAGE_PATH); // outside the try: its redirect must not be swallowed
  try {
    return storageReport((await getSnapshot()).files);
  } catch {
    return null; // shown as a notice; nothing logged, so no path can reach the logs
  }
}
