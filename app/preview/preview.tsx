"use client";

import { useEffect, useState, type ReactNode } from "react";
import { forgetPinnedFile } from "@/lib/pins";
import { forgetRecent } from "@/lib/recent";
import { parseCsv } from "@/lib/csv";
import { isTextKind, OFFICE_PREVIEW_LIMIT, TEXT_PREVIEW_LIMIT, type PreviewKind } from "@/lib/filetypes";
import { downloadHref } from "@/lib/links";
import { Skeleton } from "@/components/ui/skeleton";
import { DocxView } from "./docx-view";
import { MarkdownView } from "./markdown-view";
import { PdfView } from "./pdf-view";
import { TableView } from "./table-view";
import { ZoomImage } from "./zoom-image";

type State =
  | { status: "loading" }
  | { status: "ready"; url?: string; blob?: Blob; text?: string; view?: ReactNode; truncated?: boolean }
  | { status: "error"; message: string };

/**
 * Loads the file in the browser (the download route redirects to GitHub, which allows any origin) and
 * shows it from a blob: URL, so file bytes never pass through the server and size is not limited.
 */
export function Preview({ path, kind, mime }: { path: string; kind: PreviewKind; mime: string }) {
  const [state, setState] = useState<State>({ status: "loading" });

  useEffect(() => {
    const controller = new AbortController();
    let url: string | undefined;
    (async () => {
      const res = await fetch(downloadHref(path), { signal: controller.signal });
      if (res.status === 401) throw new Error("Your session ended. Reload the page to sign in again.");
      if (res.status === 404) {
        forgetRecent(path);
        forgetPinnedFile(path);
        throw new Error("This file is no longer in the repository.");
      }
      if (!res.ok) throw new Error("Could not load the file. Try again.");
      const blob = await res.blob();
      if (isTextKind(kind)) {
        const truncated = blob.size > TEXT_PREVIEW_LIMIT;
        const text = await blob.slice(0, TEXT_PREVIEW_LIMIT).text();
        setState({ status: "ready", text, truncated, view: await textView(kind, text) });
      } else if (kind === "docx" || kind === "xlsx") {
        if (blob.size > OFFICE_PREVIEW_LIMIT) throw new Error("This file is too large to preview. Download it instead.");
        const bytes = new Uint8Array(await blob.arrayBuffer());
        const office = await import("./office"); // the unzip and XML reading load only for these files
        const view =
          kind === "docx" ? (
            <DocxView blocks={office.parseDocx(bytes)} />
          ) : (
            <div className="flex flex-col gap-6">
              {office.parseXlsx(bytes).map((sheet, i) => (
                <TableView key={i} caption={sheet.name} rows={sheet.rows} more={sheet.more} />
              ))}
            </div>
          );
        if (!controller.signal.aborted) setState({ status: "ready", view });
      } else {
        const typed = new Blob([blob], { type: mime });
        url = URL.createObjectURL(typed);
        setState({ status: "ready", url, blob: typed });
      }
    })().catch((err: unknown) => {
      if (controller.signal.aborted) return;
      const message = err instanceof Error && !(err instanceof TypeError) ? err.message : "Could not load the file. Try again.";
      setState({ status: "error", message });
    });
    return () => {
      controller.abort();
      if (url) URL.revokeObjectURL(url);
    };
  }, [path, kind, mime]);

  if (state.status === "loading") {
    return <Skeleton aria-busy="true" aria-label="Loading preview" className="min-h-[60dvh] flex-1 rounded-xl" />;
  }
  if (state.status === "error") {
    return (
      <p role="status" className="rounded-xl border border-dashed px-4 py-12 text-center text-sm text-muted-foreground">
        {state.message}
      </p>
    );
  }
  if (state.view || kind === "text") {
    return (
      <>
        {state.view ?? (
          <pre className="flex-1 overflow-auto rounded-xl border bg-card p-4 font-mono text-[13px] leading-relaxed break-words whitespace-pre-wrap shadow-xs sm:p-6">
            {state.text}
          </pre>
        )}
        {state.truncated && <p className="mt-2 text-sm text-muted-foreground">Only the first 1 MB is shown. Download for the rest.</p>}
      </>
    );
  }
  if (kind === "image") {
    return <ZoomImage key={state.url} src={state.url} />;
  }
  return <PdfView path={path} url={state.url!} blob={state.blob!} />;
}

/** Markdown and CSV shown formatted (marked loads only for Markdown); other text as it is. */
async function textView(kind: PreviewKind, text: string): Promise<ReactNode> {
  if (kind === "markdown") {
    const { lexer } = await import("marked");
    return <MarkdownView tokens={lexer(text)} />;
  }
  if (kind === "csv" || kind === "tsv") {
    const { rows, more } = parseCsv(text, kind === "tsv" ? "\t" : ",");
    return <TableView rows={rows} more={more} />;
  }
  return undefined;
}
