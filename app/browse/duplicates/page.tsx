import { CopyCheck, TriangleAlert } from "lucide-react";
import Link from "next/link";
import { Suspense, type ReactNode } from "react";
import { Empty, EmptyDescription, EmptyHeader, EmptyMedia, EmptyTitle } from "@/components/ui/empty";
import { Skeleton } from "@/components/ui/skeleton";
import { ownerAccount, requireOwner } from "@/lib/auth";
import { findDuplicates, type DuplicateGroup } from "@/lib/duplicates";
import { parentDir, previewHref } from "@/lib/links";
import { getSource, type Snapshot } from "@/lib/source";
import { baseName, formatSize } from "@/lib/tree";
import { AppBar } from "../../app-bar";
import { FileBadge } from "../../file-badge";

const plural = (n: number, word: string) => `${n.toLocaleString("en")} ${word}${n === 1 ? "" : "s"}`;

export default function DuplicatesPage() {
  return (
    <Suspense fallback={<DuplicatesSkeleton />}>
      <DuplicateFiles />
    </Suspense>
  );
}

/** Files that are exact copies of each other (same git blob), read-only: nothing here deletes anything. */
async function DuplicateFiles() {
  await requireOwner("/browse/duplicates");
  let snapshot: Snapshot | null = null;
  try {
    snapshot = await getSource().snapshot();
  } catch {
    // shown below
  }
  const found = snapshot && findDuplicates(snapshot.files, snapshot.shas);

  return (
    <>
      <AppBar title="Duplicate files" back={{ href: "/browse", label: "Back to files" }} account={ownerAccount()} />
      <main className="mx-auto w-full max-w-5xl space-y-6 px-4 pt-5 pb-16 sm:pt-8">
        {!found ? (
          <Notice role="alert" icon={<TriangleAlert />} title="Could not reach GitHub" text="Try again in a minute." />
        ) : found.groups.length === 0 ? (
          <Notice icon={<CopyCheck />} title="No duplicate files" text="Every file is different from all the others." />
        ) : (
          <>
            <p className="text-sm text-muted-foreground">
              {plural(found.groups.length, "duplicate group")}, {formatSize(found.wasted)} could be freed
            </p>
            <ul className="space-y-6">
              {found.groups.map((group) => (
                <Group key={group.files[0].path} group={group} />
              ))}
            </ul>
          </>
        )}
      </main>
    </>
  );
}

function Group({ group }: { group: DuplicateGroup }) {
  const title = [...new Set(group.files.map((f) => baseName(f.path)))].join(", ");
  return (
    <li>
      <section aria-label={title}>
        <div className="mb-2 flex flex-wrap items-baseline justify-between gap-x-3 gap-y-0.5 px-1">
          <h2 className="min-w-0 truncate text-sm font-medium" title={title}>
            {title}
          </h2>
          <p className="shrink-0 text-xs text-muted-foreground tabular-nums">
            {group.files.length} copies · {formatSize(group.wasted)} wasted
          </p>
        </div>
        <ul className="divide-y overflow-hidden rounded-xl border bg-card text-card-foreground shadow-xs">
          {group.files.map((file) => (
            <li key={file.path}>
              <Link
                href={previewHref(file.path)}
                prefetch={false}
                className="flex min-h-11 items-center gap-3 px-4 py-3 outline-none transition-colors hover:bg-accent/60 focus-visible:bg-accent"
              >
                <FileBadge name={baseName(file.path)} />
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-sm font-medium" title={baseName(file.path)}>
                    {baseName(file.path)}
                  </span>
                  <span className="mt-0.5 block truncate text-xs text-muted-foreground">
                    {parentDir(file.path) || "All files"} · {formatSize(file.size)}
                  </span>
                </span>
              </Link>
            </li>
          ))}
        </ul>
      </section>
    </li>
  );
}

function Notice({ title, text, icon, role }: { title: string; text: string; icon: ReactNode; role?: "alert" }) {
  return (
    <Empty role={role} className="rounded-xl border border-dashed">
      <EmptyHeader>
        <EmptyMedia variant="icon">{icon}</EmptyMedia>
        <EmptyTitle>{title}</EmptyTitle>
        <EmptyDescription>{text}</EmptyDescription>
      </EmptyHeader>
    </Empty>
  );
}

function DuplicatesSkeleton() {
  return (
    <div aria-busy="true" aria-label="Loading" className="mx-auto w-full max-w-5xl space-y-6 px-4 pt-20 sm:pt-24">
      <Skeleton className="h-4 w-56" />
      {Array.from({ length: 2 }, (_, i) => (
        <div key={i} className="divide-y rounded-xl border">
          {Array.from({ length: 2 }, (_, j) => (
            <div key={j} className="flex items-center gap-3 px-4 py-3">
              <Skeleton className="size-10 rounded-lg" />
              <Skeleton className="h-4 flex-1" />
            </div>
          ))}
        </div>
      ))}
    </div>
  );
}
