"use client";

import { useEffect, useState } from "react";
import { forgetRecent } from "@/lib/recent";
import { TEXT_PREVIEW_LIMIT, type PreviewKind } from "@/lib/filetypes";
import { downloadHref } from "@/lib/links";
import { Maximize2 } from "lucide-react";
import { buttonVariants } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";

type State =
  | { status: "loading" }
  | { status: "ready"; url?: string; text?: string; truncated?: boolean }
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
        throw new Error("This file is no longer in the repository.");
      }
      if (!res.ok) throw new Error("Could not load the file. Try again.");
      const blob = await res.blob();
      if (kind === "text") {
        const truncated = blob.size > TEXT_PREVIEW_LIMIT;
        const text = await blob.slice(0, TEXT_PREVIEW_LIMIT).text();
        setState({ status: "ready", text, truncated });
      } else {
        url = URL.createObjectURL(new Blob([blob], { type: mime }));
        setState({ status: "ready", url });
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
  if (kind === "text") {
    return (
      <>
        <pre className="flex-1 overflow-auto rounded-xl border bg-card p-4 font-mono text-[13px] leading-relaxed break-words whitespace-pre-wrap shadow-xs sm:p-6">
          {state.text}
        </pre>
        {state.truncated && <p className="mt-2 text-sm text-muted-foreground">Only the first 1 MB is shown. Download for the rest.</p>}
      </>
    );
  }
  if (kind === "image") {
    return (
      // eslint-disable-next-line @next/next/no-img-element -- a local blob: URL, not an optimisable remote image
      <img src={state.url} alt="" className="mx-auto max-h-[80dvh] w-auto max-w-full rounded-xl border object-contain shadow-sm" />
    );
  }
  return (
    <>
      <iframe src={state.url} title="PDF preview" className="min-h-[72dvh] w-full flex-1 rounded-xl border bg-white shadow-xs" />
      <a href={state.url} target="_blank" rel="noopener" className={buttonVariants({ variant: "outline", className: "mt-3 self-start" })}>
        <Maximize2 />
        Open full screen
      </a>
    </>
  );
}
