"use client";

import { History } from "lucide-react";
import Link from "next/link";
import { useMemo, useSyncExternalStore } from "react";
import { Button } from "@/components/ui/button";
import { parentDir, previewHref } from "@/lib/links";
import { clearRecent, parseRecent, recentSnapshot, subscribeRecent } from "@/lib/recent";
import { baseName } from "@/lib/tree";
import { FileBadge } from "../file-badge";

/** The files opened last on this device, for one tap back. Nothing shows until there is something to show. */
export function RecentFiles() {
  const raw = useSyncExternalStore(subscribeRecent, recentSnapshot, () => "[]");
  const paths = useMemo(() => parseRecent(raw), [raw]);
  if (paths.length === 0) return null;

  return (
    <section aria-label="Recent">
      <div className="mb-1 flex items-center justify-between">
        <h2 className="flex items-center gap-1.5 text-sm font-medium text-muted-foreground">
          <History aria-hidden className="size-4" />
          Recent
        </h2>
        <Button variant="ghost" onClick={clearRecent} className="text-muted-foreground">
          Clear
        </Button>
      </div>
      <ul className="divide-y overflow-hidden rounded-xl border bg-card text-card-foreground shadow-xs">
        {paths.map((path) => (
          <li key={path}>
            <Link href={previewHref(path)} prefetch={false} className="flex items-center gap-3 py-3 pr-4 pl-4 outline-none transition-colors hover:bg-accent/60 focus-visible:bg-accent">
              <FileBadge name={baseName(path)} />
              <span className="min-w-0 flex-1">
                <span className="block truncate text-sm font-medium" title={baseName(path)}>
                  {baseName(path)}
                </span>
                <span className="mt-0.5 block truncate text-xs text-muted-foreground">{parentDir(path) || "All files"}</span>
              </span>
            </Link>
          </li>
        ))}
      </ul>
    </section>
  );
}
