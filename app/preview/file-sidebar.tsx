"use client";

import { FolderTree, X } from "lucide-react";
import { useSearchParams } from "next/navigation";
import { useEffect, useRef } from "react";
import { Button } from "@/components/ui/button";
import type { RepoFile } from "@/lib/tree";
import { FileTree } from "./file-tree";

/**
 * The file list beside a preview: a sidebar on wide screens, and on phones a Files button that slides the same
 * list in from the left. Opening a file from it closes the panel.
 */
export function FileSidebar({ files }: { files: RepoFile[] }) {
  const current = useSearchParams().get("path") ?? "";
  const panel = useRef<HTMLDialogElement>(null);

  useEffect(() => {
    panel.current?.close();
  }, [current]);

  const openPanel = () => {
    panel.current?.showModal();
    panel.current?.querySelector('[aria-current="page"]')?.scrollIntoView({ block: "center" });
  };

  return (
    <>
      {/* under the bar: 56 px and its 1 px border */}
      <aside className="sticky top-[57px] hidden h-[calc(100dvh-57px)] w-72 shrink-0 flex-col border-r bg-muted/30 lg:flex">
        <FileTree files={files} />
      </aside>

      <Button
        variant="secondary"
        onClick={openPanel}
        className="fixed right-4 bottom-[calc(1rem+env(safe-area-inset-bottom))] z-30 rounded-full border shadow-md lg:hidden"
      >
        <FolderTree className="size-5" />
        Files
      </Button>
      <dialog
        ref={panel}
        aria-label="Files"
        // a tap on the dimmed area outside the panel closes it
        onClick={(e) => e.target === e.currentTarget && e.currentTarget.close()}
        className="m-0 h-dvh max-h-none w-80 max-w-[85vw] flex-col border-r bg-background text-foreground backdrop:bg-black/40 open:flex lg:hidden"
      >
        <div className="flex items-center justify-between border-b py-1 pr-1 pl-4">
          <h2 className="text-base font-semibold">Files</h2>
          <Button variant="ghost" size="icon" aria-label="Close" onClick={() => panel.current?.close()}>
            <X />
          </Button>
        </div>
        <FileTree files={files} />
      </dialog>
    </>
  );
}
