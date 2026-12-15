import { Download, FolderOpen, Search, SearchX, TriangleAlert } from "lucide-react";
import Link from "next/link";
import { notFound } from "next/navigation";
import { Suspense, type ReactNode } from "react";
import { Breadcrumb, BreadcrumbItem, BreadcrumbLink, BreadcrumbList, BreadcrumbPage, BreadcrumbSeparator } from "@/components/ui/breadcrumb";
import { buttonVariants } from "@/components/ui/button";
import { Empty, EmptyDescription, EmptyHeader, EmptyMedia, EmptyTitle } from "@/components/ui/empty";
import { Input } from "@/components/ui/input";
import { Skeleton } from "@/components/ui/skeleton";
import { ownerAccount, requireOwner } from "@/lib/auth";
import { asFilter, FILTERS, fileGroup, previewKind, type FilterGroup } from "@/lib/filetypes";
import { browseHref, parentDir, previewHref, searchHref } from "@/lib/links";
import { isSafePath } from "@/lib/paths";
import { getSource, type Snapshot } from "@/lib/source";
import { baseName, countFolders, folderExists, formatSize, listFolder, searchFiles, sortFiles, SORTS, subfolderStats, asSort, type RepoFile, type Sort } from "@/lib/tree";
import { contentCandidates } from "@/lib/content-search";
import { cn } from "@/lib/utils";
import { AppBar } from "../app-bar";
import { DownloadLink } from "../download-link";
import { extensionLabel, FileBadge, FolderBadge, groupIcon } from "../file-badge";
import { PinButton } from "./pin-button";
import { Pinned } from "./pinned";
import { RecentFiles } from "./recent-files";
import { RecentlyChanged } from "./recently-changed";
import { SearchShortcut } from "./search-shortcut";
import { TokenWarning } from "./token-warning";
import { ContentSearch } from "./content-search";
import { ZipButton } from "./zip-button";

const RESULT_LIMIT = 100;
const ROOT = "All files";
const first = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v) ?? "";
const plural = (n: number, word: string) => `${n.toLocaleString("en")} ${word}${n === 1 ? "" : "s"}`;

export default function BrowsePage({ searchParams }: PageProps<"/browse">) {
  return (
    <Suspense fallback={<BrowseSkeleton />}>
      <Browse searchParams={searchParams} />
    </Suspense>
  );
}

async function Browse({ searchParams }: Pick<PageProps<"/browse">, "searchParams">) {
  const params = await searchParams;
  const dir = first(params.dir);
  const query = first(params.q).trim().slice(0, 200);
  const type = asFilter(first(params.type));
  const sort = asSort(first(params.sort));
  const searching = Boolean(query || type);
  await requireOwner(browseHref(dir));
  if (dir && !isSafePath(dir)) notFound();

  let snapshot: Snapshot | null = null;
  try {
    snapshot = await getSource().snapshot();
  } catch {
    // shown below
  }
  if (snapshot && !folderExists(snapshot.files, dir)) notFound();

  const filterLabel = FILTERS.find((f) => f.group === type)?.label;
  const title = searching ? (query ? "Search" : (filterLabel ?? "Search")) : dir ? baseName(dir) : "Docs";
  const back = searching ? { href: browseHref(dir), label: "Close search" } : dir ? { href: browseHref(parentDir(dir)), label: "Up one folder" } : undefined;
  const home = !searching && !dir;

  return (
    <>
      <AppBar title={title} back={back} account={ownerAccount()}>
        {!home && (
          <>
            <SearchForm query={query} type={type} />
            {dir && !searching && <Breadcrumbs dir={dir} />}
          </>
        )}
      </AppBar>
      <main className="mx-auto w-full max-w-5xl px-4 pt-5 pb-16 sm:pt-8">
        {!snapshot ? (
          <div className="space-y-8 sm:space-y-10">
            <Notice role="alert" icon={<TriangleAlert />} title="Could not reach GitHub" text="Try again in a minute." />
            {/* this device's own lists still show, so the owner sees what they pinned */}
            {home && (
              <>
                <Pinned />
                <RecentFiles />
              </>
            )}
          </div>
        ) : searching ? (
          <Results all={snapshot.files} files={searchFiles(snapshot.files, query, RESULT_LIMIT, type)} query={query} type={type} />
        ) : home ? (
          <Home snapshot={snapshot} sort={sort} />
        ) : (
          <Folder files={snapshot.files} dir={dir} sort={sort} />
        )}
      </main>
    </>
  );
}

function SearchForm({ query = "", type = null, large = false }: { query?: string; type?: FilterGroup | null; large?: boolean }) {
  return (
    <form action="/browse" method="get" role="search" className="relative">
      <Search className={cn("pointer-events-none absolute top-1/2 left-3.5 -translate-y-1/2 text-muted-foreground", large ? "size-5" : "size-4.5")} />
      <Input
        type="search"
        name="q"
        defaultValue={query}
        placeholder="Search all files"
        aria-label="Search all files"
        enterKeyHint="search"
        aria-keyshortcuts="/"
        className={cn("peer bg-background pl-11 dark:bg-input/30", large ? "h-12 rounded-xl text-base shadow-sm md:text-base" : "h-11 rounded-lg")}
      />
      <kbd
        aria-hidden
        className="pointer-events-none absolute top-1/2 right-3 hidden -translate-y-1/2 rounded border bg-muted px-1.5 font-mono text-xs text-muted-foreground pointer-fine:inline peer-focus:hidden peer-[:not(:placeholder-shown)]:hidden"
      >
        /
      </kbd>
      <SearchShortcut />
      {type && <input type="hidden" name="type" value={type} />}
    </form>
  );
}

/** Links that show every file of one type; tapping the active one clears it. Types with no files are left out. */
function TypeFilters({ files, active = null, query = "" }: { files: RepoFile[]; active?: FilterGroup | null; query?: string }) {
  const counts = new Map<string, number>();
  for (const f of files) counts.set(fileGroup(f.path), (counts.get(fileGroup(f.path)) ?? 0) + 1);
  const shown = FILTERS.filter((f) => counts.get(f.group));
  if (shown.length === 0) return null;
  return (
    <nav aria-label="File types" className="-mx-4 flex gap-2 overflow-x-auto px-4 pb-1 [scrollbar-width:none]">
      {shown.map((f) => {
        const Icon = groupIcon(f.group);
        const on = active === f.group;
        return (
          <Link
            key={f.group}
            href={searchHref(query, on ? null : f.group)}
            aria-current={on ? "true" : undefined}
            className={cn(
              "inline-flex h-10 shrink-0 items-center gap-1.5 rounded-full border px-3.5 text-sm font-medium shadow-xs transition-colors outline-none focus-visible:ring-[3px] focus-visible:ring-ring/50",
              on ? "border-primary bg-primary text-primary-foreground" : "bg-background hover:bg-accent dark:bg-input/30 dark:hover:bg-input/50",
            )}
          >
            <Icon className="size-4" />
            {f.label}
            <span className={cn("text-xs tabular-nums", on ? "opacity-70" : "text-muted-foreground")}>{counts.get(f.group)}</span>
          </Link>
        );
      })}
    </nav>
  );
}

function Breadcrumbs({ dir }: { dir: string }) {
  const parts = dir.split("/");
  return (
    <Breadcrumb className="mt-2.5">
      <BreadcrumbList className="flex-nowrap overflow-x-auto whitespace-nowrap [scrollbar-width:none] sm:gap-1.5">
        <BreadcrumbItem>
          <BreadcrumbLink href="/browse">{ROOT}</BreadcrumbLink>
        </BreadcrumbItem>
        {parts.map((name, i) => (
          <BreadcrumbCrumb key={i} name={name} href={i === parts.length - 1 ? null : browseHref(parts.slice(0, i + 1).join("/"))} />
        ))}
      </BreadcrumbList>
    </Breadcrumb>
  );
}

function BreadcrumbCrumb({ name, href }: { name: string; href: string | null }) {
  return (
    <>
      <BreadcrumbSeparator />
      <BreadcrumbItem>
        {href ? (
          <BreadcrumbLink href={href}>{name}</BreadcrumbLink>
        ) : (
          <BreadcrumbPage>{name}</BreadcrumbPage>
        )}
      </BreadcrumbItem>
    </>
  );
}

/** The root: a large search, type shortcuts, then the top-level folders and files. */
function Home({ snapshot, sort }: { snapshot: Snapshot; sort: Sort }) {
  const { files } = snapshot;
  const listing = listFolder(files, "");
  return (
    <div className="space-y-8 sm:space-y-10">
      <TokenWarning expiration={snapshot.facts.tokenExpiration} />
      <section aria-label="Find a file" className="space-y-4">
        <h2 className="text-2xl font-semibold tracking-tight sm:text-3xl">Your documents</h2>
        <SearchForm large />
        <TypeFilters files={files} />
      </section>
      <Pinned />
      <RecentFiles />
      <Suspense fallback={null}>
        <RecentlyChanged snapshot={snapshot} />
      </Suspense>
      <Contents files={files} dir="" listing={listing} sort={sort} />
    </div>
  );
}

function Folder({ files, dir, sort }: { files: RepoFile[]; dir: string; sort: Sort }) {
  const listing = listFolder(files, dir);
  if (listing.folders.length + listing.files.length === 0) return <Notice icon={<FolderOpen />} title="This folder is empty" />;
  return <Contents files={files} dir={dir} listing={listing} sort={sort} />;
}

/** A folder's subfolders as cards and its files as a list, with a summary line and the zip button. */
function Contents({ files, dir, listing, sort }: { files: RepoFile[]; dir: string; listing: ReturnType<typeof listFolder>; sort: Sort }) {
  const prefix = dir ? `${dir}/` : "";
  const inFolder = dir ? files.filter((f) => f.path.startsWith(prefix)) : files;
  const stats = subfolderStats(files, dir);
  const total = inFolder.reduce((sum, f) => sum + f.size, 0);

  return (
    <div className="space-y-8">
      <div className="flex min-h-11 items-center justify-between gap-3">
        <p className="text-sm text-muted-foreground">
          {dir
            ? [listing.folders.length && plural(listing.folders.length, "folder"), listing.files.length && plural(listing.files.length, "file"), formatSize(total)]
                .filter(Boolean)
                .join(" · ")
            : `${plural(files.length, "file")} in ${plural(countFolders(files), "folder")} · ${formatSize(total)}`}
          {!dir && (
            <>
              {" · "}
              <Link href="/browse/duplicates" className="py-3 whitespace-nowrap underline-offset-4 hover:text-foreground hover:underline">
                Duplicates
              </Link>
              {" · "}
              <Link href="/storage" className="py-3 whitespace-nowrap underline-offset-4 hover:text-foreground hover:underline">
                Storage
              </Link>
            </>
          )}
        </p>
        <div className="flex shrink-0 items-start gap-2">
          {dir && <PinButton dir={dir} />}
          <ZipButton folder={dir} files={inFolder} />
        </div>
      </div>
      {listing.folders.length > 0 && (
        <Section title="Folders">
          <ul className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-4">
            {listing.folders.map((name) => {
              const s = stats.get(name) ?? { count: 0, size: 0 };
              return (
                <li key={name}>
                  <Link
                    href={browseHref(prefix + name)}
                    className="flex h-full items-center gap-3 rounded-xl border bg-card p-3 text-card-foreground shadow-xs transition-[border-color,box-shadow] outline-none hover:border-foreground/20 hover:shadow-md focus-visible:ring-[3px] focus-visible:ring-ring/50"
                  >
                    <FolderBadge />
                    <span className="min-w-0 flex-1">
                      <span className="block truncate text-sm font-medium" title={name}>
                        {name}
                      </span>
                      <span className="mt-0.5 block text-xs text-muted-foreground">
                        <span className="whitespace-nowrap">{plural(s.count, "file")} ·</span> <span className="whitespace-nowrap">{formatSize(s.size)}</span>
                      </span>
                    </span>
                  </Link>
                </li>
              );
            })}
          </ul>
        </Section>
      )}
      {listing.files.length > 0 && (
        <Section title="Files" action={listing.files.length > 1 && <SortLinks dir={dir} active={sort} />}>
          <FileList files={sortFiles(listing.files, sort)} />
        </Section>
      )}
    </div>
  );
}

function Results({ all, files, query, type }: { all: RepoFile[]; files: RepoFile[]; query: string; type: FilterGroup | null }) {
  const candidates = query ? contentCandidates(all, files.map((f) => f.path), type) : [];
  const count = files.length === RESULT_LIMIT ? `First ${RESULT_LIMIT} matches` : `${files.length} ${files.length === 1 ? "match" : "matches"}`;
  return (
    <div className="space-y-5">
      <TypeFilters files={all} active={type} query={query} />
      {files.length === 0 ? (
        <Notice
          icon={<SearchX />}
          title="No files match"
          text={query ? `Nothing has “${query}” in its name or folder${type ? " among these files" : ""}.` : "There are no files of this type."}
        />
      ) : (
        <Section title={count}>
          <FileList files={files} showFolder />
          {files.length === RESULT_LIMIT && <p className="mt-3 text-sm text-muted-foreground">Add a word to narrow them.</p>}
        </Section>
      )}
      {query && candidates.length > 0 && <ContentSearch key={`${query} ${type}`} files={candidates} query={query} />}
    </div>
  );
}

function Section({ title, action, children }: { title: string; action?: ReactNode; children: ReactNode }) {
  return (
    <section aria-label={title}>
      <div className="mb-3 flex items-center justify-between gap-3">
        <h2 className="text-sm font-medium text-muted-foreground">{title}</h2>
        {action}
      </div>
      {children}
    </section>
  );
}

const SORT_LABELS: Record<Sort, string> = { name: "Name", size: "Size", type: "Type" };

/** Name, Size, Type: links that keep the folder and put the order in the address. */
function SortLinks({ dir, active }: { dir: string; active: Sort }) {
  return (
    <nav aria-label="Sort files" className="inline-flex shrink-0 rounded-lg border bg-muted p-0.5 dark:bg-input/30">
      {SORTS.map((s) => (
        <Link
          key={s}
          href={browseHref(dir, s)}
          aria-current={s === active ? "true" : undefined}
          className={cn(
            "inline-flex h-11 items-center rounded-md px-3.5 text-sm font-medium transition-colors outline-none focus-visible:ring-[3px] focus-visible:ring-ring/50 sm:h-8",
            s === active ? "bg-background text-foreground shadow-xs dark:bg-input/50" : "text-muted-foreground hover:text-foreground",
          )}
        >
          {SORT_LABELS[s]}
        </Link>
      ))}
    </nav>
  );
}

function FileList({ files, showFolder = false }: { files: RepoFile[]; showFolder?: boolean }) {
  return (
    <ul className="divide-y overflow-hidden rounded-xl border bg-card text-card-foreground shadow-xs">
      {files.map((file) => (
        <FileRow key={file.path} file={file} showFolder={showFolder} />
      ))}
    </ul>
  );
}

/** Tapping the row previews the file when it can be shown, else downloads it; the button always downloads. */
function FileRow({ file, showFolder }: { file: RepoFile; showFolder: boolean }) {
  const name = baseName(file.path);
  const row = "flex min-w-0 flex-1 items-center gap-3 py-3 pr-1 pl-4 outline-none transition-colors hover:bg-accent/60 focus-visible:bg-accent";
  const body = (
    <>
      <FileBadge name={name} />
      <span className="min-w-0 flex-1">
        <span className="block truncate text-sm font-medium" title={name}>
          {name}
        </span>
        <span className="mt-0.5 block truncate text-xs text-muted-foreground">
          {showFolder ? `${parentDir(file.path) || ROOT} · ${formatSize(file.size)}` : [extensionLabel(name), formatSize(file.size)].filter(Boolean).join(" · ")}
        </span>
      </span>
    </>
  );
  return (
    <li className="flex items-center pr-2">
      {previewKind(file.path) ? (
        <Link href={previewHref(file.path)} prefetch={false} className={row}>
          {body}
        </Link>
      ) : (
        <DownloadLink path={file.path} className={row}>
          {body}
        </DownloadLink>
      )}
      <DownloadLink path={file.path} label={`Download ${name}`} className={cn(buttonVariants({ variant: "ghost", size: "icon" }), "text-muted-foreground")}>
        <Download className="size-5" />
      </DownloadLink>
    </li>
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

function BrowseSkeleton() {
  return (
    <div aria-busy="true" aria-label="Loading" className="mx-auto w-full max-w-5xl space-y-8 px-4 pt-20 sm:pt-24">
      <Skeleton className="h-12 rounded-xl" />
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-4">
        {Array.from({ length: 4 }, (_, i) => (
          <Skeleton key={i} className="h-16 rounded-xl" />
        ))}
      </div>
      <div className="divide-y rounded-xl border">
        {Array.from({ length: 5 }, (_, i) => (
          <div key={i} className="flex items-center gap-3 px-4 py-3">
            <Skeleton className="size-10 rounded-lg" />
            <Skeleton className="h-4 flex-1" />
          </div>
        ))}
      </div>
    </div>
  );
}
