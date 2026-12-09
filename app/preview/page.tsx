import { Download, FileQuestion, SlidersHorizontal } from "lucide-react";
import Link from "next/link";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import { buttonVariants } from "@/components/ui/button";
import { Empty, EmptyDescription, EmptyHeader, EmptyMedia, EmptyTitle } from "@/components/ui/empty";
import { requireOwner } from "@/lib/auth";
import { mimeType, previewKind } from "@/lib/filetypes";
import { browseHref, parentDir, previewHref } from "@/lib/links";
import { isSafePath } from "@/lib/paths";
import { baseName } from "@/lib/tree";
import { cn } from "@/lib/utils";
import { AppBar } from "../app-bar";
import { DownloadLink } from "../download-link";
import { Preview } from "./preview";
import { RememberFile } from "./remember-file";

export default function PreviewPage({ searchParams }: PageProps<"/preview">) {
  return (
    <Suspense fallback={<p className="p-4 text-sm text-muted-foreground">Loading…</p>}>
      <PreviewFile searchParams={searchParams} />
    </Suspense>
  );
}

// The route handler checks that the file is listed; this page only needs a well-formed path.
async function PreviewFile({ searchParams }: Pick<PageProps<"/preview">, "searchParams">) {
  const raw = (await searchParams).path;
  const path = Array.isArray(raw) ? raw[0] : raw;
  await requireOwner(path ? previewHref(path) : "/browse");
  if (!isSafePath(path)) notFound();
  const kind = previewKind(path);

  const name = baseName(path);

  return (
    <div className="flex min-h-dvh flex-col">
      <RememberFile path={path} />
      <AppBar
        title={name}
        back={{ href: browseHref(parentDir(path)), label: "Back to folder" }}
        actions={
          <>
            {(kind === "pdf" || kind === "image") && (
              <Link href={`/tools?path=${encodeURIComponent(path)}`} aria-label="Compress or convert" title="Compress or convert" className={cn(buttonVariants({ variant: "ghost", size: "icon" }), "text-muted-foreground")}>
                <SlidersHorizontal className="size-5" />
              </Link>
            )}
            <DownloadLink path={path} className={cn(buttonVariants(), "ml-1")}>
              <Download />
              Download
            </DownloadLink>
          </>
        }
      />
      <main className="mx-auto flex w-full max-w-5xl flex-1 flex-col px-3 py-4 sm:px-4 sm:py-6">
        {kind ? (
          <Preview key={path} path={path} kind={kind} mime={mimeType(path)} />
        ) : (
          <Empty className="rounded-xl border border-dashed">
            <EmptyHeader>
              <EmptyMedia variant="icon">
                <FileQuestion />
              </EmptyMedia>
              <EmptyTitle className="break-all">{name}</EmptyTitle>
              <EmptyDescription>This file type has no preview. Use Download.</EmptyDescription>
            </EmptyHeader>
          </Empty>
        )}
      </main>
    </div>
  );
}
