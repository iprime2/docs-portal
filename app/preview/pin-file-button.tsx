"use client";

import { Pin } from "lucide-react";
import { useSyncExternalStore } from "react";
import { parsePinnedFiles, pinnedFilesSnapshot, subscribePinnedFiles, togglePinnedFile } from "@/lib/pins";
import { cn } from "@/lib/utils";
import { actionClass } from "./more-menu";

/**
 * Pins this file to the home page on this device, or unpins it. A toggle: its name stays "Pin to home" and
 * aria-pressed says whether it is on; a filled pin shows it.
 */
export function PinFileButton({ path }: { path: string }) {
  const raw = useSyncExternalStore(subscribePinnedFiles, pinnedFilesSnapshot, () => "[]");
  const pinned = parsePinnedFiles(raw).includes(path);
  return (
    <button
      type="button"
      aria-pressed={pinned}
      title={pinned ? "Unpin from home" : "Pin to home"}
      className={cn(actionClass, pinned && "text-foreground")}
      onClick={() => togglePinnedFile(path)}
    >
      <Pin className={cn("size-5", pinned && "fill-current")} />
      <span className="sm:sr-only">Pin to home</span>
    </button>
  );
}
