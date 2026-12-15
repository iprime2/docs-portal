import { FileQuestion } from "lucide-react";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import { Empty, EmptyDescription, EmptyHeader, EmptyMedia, EmptyTitle } from "@/components/ui/empty";
import { requireOwner } from "@/lib/auth";
import { mimeType, previewKind } from "@/lib/filetypes";
import { previewHref } from "@/lib/links";
import { isSafePath } from "@/lib/paths";
import { getSource } from "@/lib/source";
import { baseName, neighbours, type Neighbours } from "@/lib/tree";
import { FileStepper } from "./file-stepper";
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
  const mime = mimeType(path);
  let steps: Neighbours | null = null;
  try {
    steps = neighbours((await getSource().snapshot()).files, path);
  } catch {
    // no stepping without the list; the preview still works
  }

  return (
    <div className="flex flex-1 flex-col">
      <RememberFile path={path} />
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
