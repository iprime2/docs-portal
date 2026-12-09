"use client";

import { Pin, X } from "lucide-react";
import Link from "next/link";
import { useMemo, useSyncExternalStore } from "react";
import { buttonVariants } from "@/components/ui/button";
import { browseHref, parentDir } from "@/lib/links";
import { parsePins, pinsSnapshot, subscribePins, togglePin } from "@/lib/pins";
import { baseName } from "@/lib/tree";
import { cn } from "@/lib/utils";
import { FolderBadge } from "../file-badge";

/** The folders pinned on this device, one tap away. Nothing shows until a folder is pinned. */
export function PinnedFolders() {
  const raw = useSyncExternalStore(subscribePins, pinsSnapshot, () => "[]");
  const dirs = useMemo(() => parsePins(raw), [raw]);
  if (dirs.length === 0) return null;

  return (
    <section aria-label="Pinned">
      <h2 className="mb-3 flex items-center gap-1.5 text-sm font-medium text-muted-foreground">
        <Pin aria-hidden className="size-4" />
        Pinned
      </h2>
      <ul className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
        {dirs.map((dir) => (
          <li key={dir} className="flex items-center rounded-xl border bg-card pr-1 text-card-foreground shadow-xs">
            <Link href={browseHref(dir)} className="flex min-w-0 flex-1 items-center gap-3 rounded-l-xl p-3 outline-none transition-colors hover:bg-accent/60 focus-visible:bg-accent">
              <FolderBadge />
              <span className="min-w-0 flex-1">
                <span className="block truncate text-sm font-medium" title={baseName(dir)}>
                  {baseName(dir)}
                </span>
                <span className="mt-0.5 block truncate text-xs text-muted-foreground">{parentDir(dir) || "All files"}</span>
              </span>
            </Link>
            <button type="button" onClick={() => togglePin(dir)} aria-label={`Unpin ${baseName(dir)}`} title="Unpin" className={cn(buttonVariants({ variant: "ghost", size: "icon" }), "text-muted-foreground")}>
              <X className="size-4" />
            </button>
          </li>
        ))}
      </ul>
    </section>
  );
}
