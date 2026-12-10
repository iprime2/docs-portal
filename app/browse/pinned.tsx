"use client";

import { Pin, X } from "lucide-react";
import Link from "next/link";
import { useMemo, useSyncExternalStore, type ReactNode } from "react";
import { buttonVariants } from "@/components/ui/button";
import { browseHref, parentDir, previewHref } from "@/lib/links";
import { parsePinnedFiles, parsePins, pinnedFilesSnapshot, pinsSnapshot, subscribePinnedFiles, subscribePins, togglePin, togglePinnedFile } from "@/lib/pins";
import { baseName } from "@/lib/tree";
import { cn } from "@/lib/utils";
import { FileBadge, FolderBadge } from "../file-badge";

/** The folders, then the files, pinned on this device, one tap away. Nothing shows until something is pinned. */
export function Pinned() {
  const rawDirs = useSyncExternalStore(subscribePins, pinsSnapshot, () => "[]");
  const rawFiles = useSyncExternalStore(subscribePinnedFiles, pinnedFilesSnapshot, () => "[]");
  const dirs = useMemo(() => parsePins(rawDirs), [rawDirs]);
  const files = useMemo(() => parsePinnedFiles(rawFiles), [rawFiles]);
  if (dirs.length + files.length === 0) return null;

  return (
    <section aria-label="Pinned">
      <h2 className="mb-3 flex items-center gap-1.5 text-sm font-medium text-muted-foreground">
        <Pin aria-hidden className="size-4" />
        Pinned
      </h2>
      <ul className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
        {dirs.map((dir) => (
          <PinnedItem key={`d:${dir}`} path={dir} href={browseHref(dir)} badge={<FolderBadge />} unpin={() => togglePin(dir)} />
        ))}
        {files.map((path) => (
          <PinnedItem key={`f:${path}`} path={path} href={previewHref(path)} file badge={<FileBadge name={baseName(path)} />} unpin={() => togglePinnedFile(path)} />
        ))}
      </ul>
    </section>
  );
}

function PinnedItem({ path, href, file = false, badge, unpin }: { path: string; href: string; file?: boolean; badge: ReactNode; unpin: () => void }) {
  const name = baseName(path);
  return (
    <li className="flex items-center rounded-xl border bg-card pr-1 text-card-foreground shadow-xs">
      <Link href={href} prefetch={file ? false : undefined} className="flex min-w-0 flex-1 items-center gap-3 rounded-l-xl p-3 outline-none transition-colors hover:bg-accent/60 focus-visible:bg-accent">
        {badge}
        <span className="min-w-0 flex-1">
          <span className="block truncate text-sm font-medium" title={name}>
            {name}
          </span>
          <span className="mt-0.5 block truncate text-xs text-muted-foreground">{parentDir(path) || "All files"}</span>
        </span>
      </Link>
      <button type="button" onClick={unpin} aria-label={`Unpin ${name}`} title="Unpin" className={cn(buttonVariants({ variant: "ghost", size: "icon" }), "text-muted-foreground")}>
        <X className="size-4" />
      </button>
    </li>
  );
}
