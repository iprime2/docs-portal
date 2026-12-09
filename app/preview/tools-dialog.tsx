"use client";

import { SlidersHorizontal, X } from "lucide-react";
import dynamic from "next/dynamic";
import { useRef, useState } from "react";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { actionClass } from "./more-menu";

// Loaded on first open, so the preview page does not carry the image and PDF engine.
const Tools = dynamic(() => import("../tools/tools").then((m) => m.Tools), {
  ssr: false,
  loading: () => <Skeleton aria-busy="true" aria-label="Loading tools" className="h-16 rounded-xl" />,
});

/** Compress or convert the open file in a dialog over the preview, instead of leaving the page. */
export function ToolsDialog({ path }: { path: string }) {
  const panel = useRef<HTMLDialogElement>(null);
  // The tools mount only while the dialog is open: closing it stops any job and frees the file's memory.
  const [open, setOpen] = useState(false);

  return (
    <>
      <button
        type="button"
        title="Compress or convert"
        className={actionClass}
        onClick={() => {
          setOpen(true);
          panel.current?.showModal();
        }}
      >
        <SlidersHorizontal className="size-5" />
        <span className="sm:sr-only">Compress or convert</span>
      </button>
      <dialog
        ref={panel}
        aria-label="Compress or convert"
        onClose={() => setOpen(false)}
        // a tap on the dimmed area outside the panel closes it
        onClick={(e) => e.target === e.currentTarget && e.currentTarget.close()}
        className="m-auto max-h-[90dvh] w-full max-w-xl flex-col overflow-hidden rounded-t-xl border bg-background text-foreground shadow-lg backdrop:bg-black/40 open:flex max-sm:mb-0 max-sm:max-w-none sm:rounded-xl"
      >
        <div className="flex items-center justify-between border-b py-1 pr-1 pl-4">
          <h2 className="text-base font-semibold">Compress or convert</h2>
          <Button variant="ghost" size="icon" aria-label="Close" onClick={() => panel.current?.close()}>
            <X />
          </Button>
        </div>
        <div className="overflow-y-auto p-4 pb-[calc(1rem+env(safe-area-inset-bottom))]">{open && <Tools path={path} />}</div>
      </dialog>
    </>
  );
}
