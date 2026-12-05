"use client";

import { useEffect, useRef, useState } from "react";
import { saveBlob } from "@/lib/save";
import { formatSize, type RepoFile } from "@/lib/tree";
import { buildZip, ZIP_LIMIT_BYTES, ZipError, zipFileName } from "@/lib/zip";
import { FolderDown } from "lucide-react";
import { Button } from "@/components/ui/button";

type State = { status: "idle" } | { status: "working"; done: number } | { status: "error"; message: string };

/** Zips a folder in the browser: each file comes from GitHub through the download route. */
export function ZipButton({ folder, files }: { folder: string; files: RepoFile[] }) {
  const [state, setState] = useState<State>({ status: "idle" });
  const controller = useRef<AbortController | null>(null);
  useEffect(() => () => controller.current?.abort(), []);

  const total = files.reduce((sum, f) => sum + f.size, 0);
  if (total > ZIP_LIMIT_BYTES) {
    return (
      <p className="max-w-44 text-right text-xs text-muted-foreground">
        Too large to zip on a phone. Open a subfolder to zip it.
      </p>
    );
  }

  async function start() {
    const ctrl = new AbortController();
    controller.current = ctrl;
    setState({ status: "working", done: 0 });
    try {
      const zip = await buildZip(files, folder, (done) => setState({ status: "working", done }), ctrl.signal);
      saveBlob(new Blob([zip as BlobPart], { type: "application/zip" }), zipFileName(folder));
      setState({ status: "idle" });
    } catch (err) {
      if (ctrl.signal.aborted) return setState({ status: "idle" });
      const message =
        err instanceof ZipError && err.reason === "signed-out"
          ? "Your session ended. Reload the page to sign in again."
          : "Some files could not be downloaded. Try again.";
      setState({ status: "error", message });
    }
  }

  if (state.status === "working") {
    return (
      <div className="flex items-center gap-2 text-sm" role="status">
        <progress value={state.done} max={files.length} className="h-1.5 w-20 accent-primary" aria-label="Zipping" />
        <span className="shrink-0 text-muted-foreground tabular-nums">
          {state.done}/{files.length}
        </span>
        <Button variant="outline" onClick={() => controller.current?.abort()}>
          Cancel
        </Button>
      </div>
    );
  }
  return (
    <div className="flex flex-col items-end gap-1">
      <Button variant="outline" onClick={start} className="shrink-0" title={`${files.length} files, ${formatSize(total)}`}>
        <FolderDown />
        Download zip
      </Button>
      {state.status === "error" && (
        <p role="status" className="max-w-56 text-right text-xs text-destructive">
          {state.message}
        </p>
      )}
    </div>
  );
}
