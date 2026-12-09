"use client";

import { Download, FileSearch } from "lucide-react";
import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { Button, buttonVariants } from "@/components/ui/button";
import { searchContents, SignedOutError, type ContentMatch } from "@/lib/content-search";
import { parentDir, previewHref } from "@/lib/links";
import { baseName, queryWords, type RepoFile } from "@/lib/tree";
import { cn } from "@/lib/utils";
import { DownloadLink } from "../download-link";
import { FileBadge } from "../file-badge";

type State =
  | { status: "idle" }
  | { status: "working"; done: number }
  | { status: "done"; matches: ContentMatch[]; failed: number }
  | { status: "error"; message: string };

const plural = (n: number, word: string) => `${n} ${word}${n === 1 ? "" : "s"}`;

/** Opt-in search of small text files' contents, read in this browser only; nothing is fetched until pressed. */
export function ContentSearch({ files, query }: { files: RepoFile[]; query: string }) {
  const [state, setState] = useState<State>({ status: "idle" });
  const controller = useRef<AbortController | null>(null);
  useEffect(() => () => controller.current?.abort(), []);

  async function start() {
    const ctrl = new AbortController();
    controller.current = ctrl;
    setState({ status: "working", done: 0 });
    try {
      const result = await searchContents(files, queryWords(query), { signal: ctrl.signal, onProgress: (done) => setState({ status: "working", done }) });
      setState({ status: "done", ...result });
    } catch (err) {
      ctrl.abort();
      if (err instanceof SignedOutError) return setState({ status: "error", message: "Your session ended. Reload the page to sign in again." });
      setState({ status: "idle" }); // cancelled
    }
  }

  if (state.status === "idle" || state.status === "error") {
    return (
      <section aria-label="Search inside text files" className="flex flex-col items-start gap-1.5">
        <Button variant="outline" onClick={start}>
          <FileSearch />
          Search inside text files
        </Button>
        <p className="text-xs text-muted-foreground">Reads up to {plural(files.length, "text file")} on this device.</p>
        {state.status === "error" && (
          <p role="status" className="text-sm text-destructive">
            {state.message}
          </p>
        )}
      </section>
    );
  }

  if (state.status === "working") {
    return (
      <div className="flex items-center gap-2 text-sm" role="status">
        <progress value={state.done} max={files.length} className="h-1.5 w-20 accent-primary" aria-label="Reading text files" />
        <span className="shrink-0 text-muted-foreground tabular-nums">
          {state.done} of {files.length} read
        </span>
        <Button variant="outline" onClick={() => controller.current?.abort()}>
          Cancel
        </Button>
      </div>
    );
  }

  const failed = state.failed > 0 && <p className="mt-3 text-sm text-muted-foreground">{plural(state.failed, "file")} could not be read.</p>;
  if (state.matches.length === 0) {
    return (
      <section aria-label="Inside text files">
        <p role="status" className="rounded-xl border border-dashed px-4 py-6 text-center text-sm text-muted-foreground">
          No text files contain “{query}”.
        </p>
        {failed}
      </section>
    );
  }
  const title = `Inside text files: ${state.matches.length} ${state.matches.length === 1 ? "match" : "matches"}`;
  return (
    <section aria-label={title}>
      <h2 role="status" className="mb-3 text-sm font-medium text-muted-foreground">
        {title}
      </h2>
      <ul className="divide-y overflow-hidden rounded-xl border bg-card text-card-foreground shadow-xs">
        {state.matches.map((m) => (
          <MatchRow key={m.path} match={m} />
        ))}
      </ul>
      {failed}
    </section>
  );
}

function MatchRow({ match }: { match: ContentMatch }) {
  const name = baseName(match.path);
  return (
    <li className="flex items-center pr-2">
      <Link
        href={previewHref(match.path)}
        prefetch={false}
        className="flex min-w-0 flex-1 items-center gap-3 py-3 pr-1 pl-4 transition-colors outline-none hover:bg-accent/60 focus-visible:bg-accent"
      >
        <FileBadge name={name} />
        <span className="min-w-0 flex-1">
          <span className="block truncate text-sm font-medium" title={name}>
            {name}
          </span>
          <span className="mt-0.5 block truncate text-xs text-muted-foreground">{parentDir(match.path) || "All files"}</span>
          <span className="mt-0.5 line-clamp-2 text-xs break-words">{match.snippet}</span>
        </span>
      </Link>
      <DownloadLink path={match.path} label={`Download ${name}`} className={cn(buttonVariants({ variant: "ghost", size: "icon" }), "text-muted-foreground")}>
        <Download className="size-5" />
      </DownloadLink>
    </li>
  );
}
