import { FileClock } from "lucide-react";
import Link from "next/link";
import { parentDir, previewHref } from "@/lib/links";
import { getSource, isSourceError, type Snapshot } from "@/lib/source";
import { baseName, formatAge, recentChanges } from "@/lib/tree";
import { FileBadge } from "../file-badge";

/**
 * The files last added or changed in the documents repository. Streamed in its own Suspense boundary: if GitHub
 * is slow or fails, or the source keeps no history, the section is left out and the rest of the home page is
 * unaffected.
 */
export async function RecentlyChanged({ snapshot }: { snapshot: Snapshot }) {
  const source = getSource();
  if (!source.recentChanges) return null;
  let changes;
  try {
    changes = recentChanges(await source.recentChanges(snapshot), snapshot.files, 5); // short, so the folders stay near the top on a phone
  } catch (e) {
    console.warn(`recently changed unavailable: ${isSourceError(e) ? e.message : "unexpected error"}`); // never a path
    return null;
  }
  if (changes.length === 0) return null;

  return (
    <section aria-label="Recently changed">
      <h2 className="mb-3 flex items-center gap-1.5 text-sm font-medium text-muted-foreground">
        <FileClock aria-hidden className="size-4" />
        Recently changed
      </h2>
      <ul className="divide-y overflow-hidden rounded-xl border bg-card text-card-foreground shadow-xs">
        {changes.map(({ path, date }) => (
          <li key={path}>
            <Link href={previewHref(path)} prefetch={false} className="flex items-center gap-3 py-3 pr-4 pl-4 outline-none transition-colors hover:bg-accent/60 focus-visible:bg-accent">
              <FileBadge name={baseName(path)} />
              <span className="min-w-0 flex-1">
                <span className="block truncate text-sm font-medium" title={baseName(path)}>
                  {baseName(path)}
                </span>
                <span className="mt-0.5 block truncate text-xs text-muted-foreground">{parentDir(path) || "All files"}</span>
              </span>
              <time dateTime={date} className="shrink-0 text-xs text-muted-foreground tabular-nums">
                {formatAge(date)}
              </time>
            </Link>
          </li>
        ))}
      </ul>
    </section>
  );
}
