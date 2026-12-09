import { HardDrive, TriangleAlert } from "lucide-react";
import Link from "next/link";
import type { ReactNode } from "react";
import { Empty, EmptyDescription, EmptyHeader, EmptyMedia, EmptyTitle } from "@/components/ui/empty";
import { Skeleton } from "@/components/ui/skeleton";
import { asFilter } from "@/lib/filetypes";
import { browseHref, parentDir, previewHref, searchHref } from "@/lib/links";
import type { StorageReport, TypeShare } from "@/lib/storage";
import { baseName, formatSize } from "@/lib/tree";
import { FileBadge, FolderBadge, GroupBadge } from "../file-badge";
import { loadStorage } from "./load";

const ROOT = "All files";
const plural = (n: number, word: string) => `${n.toLocaleString("en")} ${word}${n === 1 ? "" : "s"}`;
const row = "flex min-h-11 items-center gap-3 px-4 py-3 outline-none transition-colors hover:bg-accent/60 focus-visible:bg-accent";
const list = "divide-y overflow-hidden rounded-xl border bg-card text-card-foreground shadow-xs";

/** The report, or a notice when GitHub fails or there are no files. Checks the session itself. */
export async function Storage() {
  const report = await loadStorage();
  if (!report) return <Notice role="alert" icon={<TriangleAlert />} title="Could not reach GitHub" text="Try again in a minute." />;
  if (report.count === 0) return <Notice icon={<HardDrive />} title="No files yet" />;
  return <Report report={report} />;
}

function Report({ report }: { report: StorageReport }) {
  return (
    <div className="space-y-8 sm:space-y-10">
      <section aria-label="Total" className="space-y-1">
        <h2 className="text-2xl font-semibold tracking-tight tabular-nums sm:text-3xl">{formatSize(report.size)}</h2>
        <p className="text-sm text-muted-foreground">in {plural(report.count, "file")}</p>
      </section>

      <Section title="Space by type">
        <ul className={list}>
          {report.types.map((t) => (
            <TypeRow key={t.group} share={t} total={report.size} />
          ))}
        </ul>
      </Section>

      <Section title={`Biggest ${report.biggest.length === 1 ? "file" : `${report.biggest.length} files`}`}>
        <ol className={list}>
          {report.biggest.map((f) => (
            <li key={f.path}>
              <Link href={previewHref(f.path)} prefetch={false} className={row}>
                <FileBadge name={baseName(f.path)} />
                <Name name={baseName(f.path)} meta={parentDir(f.path) || ROOT} />
                <Size bytes={f.size} />
              </Link>
            </li>
          ))}
        </ol>
      </Section>

      {report.folders.length > 0 && (
        <Section title="Biggest folders">
          <ol className={list}>
            {report.folders.map((d) => (
              <li key={d.path}>
                <Link href={browseHref(d.path)} className={row}>
                  <FolderBadge />
                  <Name name={baseName(d.path)} meta={[parentDir(d.path), plural(d.count, "file")].filter(Boolean).join(" · ")} />
                  <Size bytes={d.size} />
                </Link>
              </li>
            ))}
          </ol>
        </Section>
      )}
    </div>
  );
}

/** A type's count, size and share, in words, over a bar of the same share; links to its filter when there is one. */
function TypeRow({ share, total }: { share: TypeShare; total: number }) {
  const percent = share.percent === 0 && share.size > 0 ? "<1%" : `${share.percent}%`;
  const width = total > 0 ? (share.size / total) * 100 : 0;
  const filter = asFilter(share.group);
  const body = (
    <>
      <GroupBadge group={share.group} />
      <span className="min-w-0 flex-1">
        <span className="flex items-baseline justify-between gap-3">
          <span className="truncate text-sm font-medium">{share.label}</span>
          <span className="shrink-0 text-sm font-medium tabular-nums">{percent}</span>
        </span>
        <span className="mt-0.5 block text-xs text-muted-foreground tabular-nums">
          {plural(share.count, "file")} · {formatSize(share.size)}
        </span>
        <span aria-hidden className="mt-2 block h-2 overflow-hidden rounded-full bg-muted dark:bg-input/50">
          <span className="block h-full rounded-full bg-brand" style={{ width: `${Math.max(width, share.size > 0 ? 1 : 0)}%` }} />
        </span>
      </span>
    </>
  );
  return <li>{filter ? <Link href={searchHref("", filter)} className={row}>{body}</Link> : <div className={row}>{body}</div>}</li>;
}

function Name({ name, meta }: { name: string; meta: string }) {
  return (
    <span className="min-w-0 flex-1">
      <span className="block truncate text-sm font-medium" title={name}>
        {name}
      </span>
      <span className="mt-0.5 block truncate text-xs text-muted-foreground">{meta}</span>
    </span>
  );
}

const Size = ({ bytes }: { bytes: number }) => <span className="shrink-0 text-sm text-muted-foreground tabular-nums">{formatSize(bytes)}</span>;

function Section({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section aria-label={title}>
      <h2 className="mb-3 text-sm font-medium text-muted-foreground">{title}</h2>
      {children}
    </section>
  );
}

function Notice({ title, text, icon, role }: { title: string; text?: string; icon: ReactNode; role?: "alert" }) {
  return (
    <Empty role={role} className="rounded-xl border border-dashed">
      <EmptyHeader>
        <EmptyMedia variant="icon">{icon}</EmptyMedia>
        <EmptyTitle>{title}</EmptyTitle>
        {text && <EmptyDescription>{text}</EmptyDescription>}
      </EmptyHeader>
    </Empty>
  );
}

export function StorageSkeleton() {
  return (
    <div aria-busy="true" aria-label="Loading" className="space-y-8">
      <Skeleton className="h-10 w-40 rounded-lg" />
      <div className="divide-y rounded-xl border">
        {Array.from({ length: 4 }, (_, i) => (
          <div key={i} className="flex items-center gap-3 px-4 py-3">
            <Skeleton className="size-10 rounded-lg" />
            <Skeleton className="h-4 flex-1" />
          </div>
        ))}
      </div>
    </div>
  );
}
