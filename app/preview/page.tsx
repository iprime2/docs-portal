import { Download, FileQuestion } from "lucide-react";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import { buttonVariants } from "@/components/ui/button";
import { Empty, EmptyDescription, EmptyHeader, EmptyMedia, EmptyTitle } from "@/components/ui/empty";
import { requireOwner } from "@/lib/auth";
import { getSnapshot } from "@/lib/github";
import { mimeType, previewKind } from "@/lib/filetypes";
import { browseHref, parentDir, previewHref } from "@/lib/links";
import { isSafePath } from "@/lib/paths";
import { baseName, neighbours, type Neighbours } from "@/lib/tree";
import { cn } from "@/lib/utils";
import { AppBar } from "../app-bar";
import { DownloadLink } from "../download-link";
import { CopyLinkButton } from "./copy-link-button";
import { FileStepper } from "./file-stepper";
import { MoreMenu } from "./more-menu";
import { PinFileButton } from "./pin-file-button";
import { Preview } from "./preview";
import { PrintButton } from "./print-button";
import { RememberFile } from "./remember-file";
import { ShareButton } from "./share-button";
import { ToolsDialog } from "./tools-dialog";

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
  const mime = mimeType(path);
  const printable = kind === "pdf" || kind === "image";
  let steps: Neighbours | null = null;
  try {
    steps = neighbours((await getSnapshot()).files, path);
  } catch {
    // no stepping without the list; the preview still works
  }

  return (
    <div className="flex min-h-dvh flex-col">
      <RememberFile path={path} />
      <AppBar
        title={name}
        back={{ href: browseHref(parentDir(path)), label: "Back to folder" }}
        actions={
          <>
            <MoreMenu>
              <PinFileButton path={path} />
              <ShareButton path={path} mime={mime} />
              {printable && <PrintButton path={path} mime={mime} />}
              <CopyLinkButton path={path} />
              {printable && <ToolsDialog path={path} />}
            </MoreMenu>
            <DownloadLink path={path} label="Download" className={cn(buttonVariants(), "ml-1 max-sm:w-11 max-sm:px-0")}>
              <Download />
              <span className="max-sm:sr-only">Download</span>
            </DownloadLink>
          </>
        }
      />
      <main className="mx-auto flex w-full max-w-5xl flex-1 flex-col px-3 py-4 sm:px-4 sm:py-6">
        {steps && <FileStepper {...steps} />}
        {kind ? (
          <Preview key={path} path={path} kind={kind} mime={mime} />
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
