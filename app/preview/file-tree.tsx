"use client";

import { ChevronRight, Folder, Search } from "lucide-react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { createElement, useEffect, useMemo, useRef, useState } from "react";
import { Input } from "@/components/ui/input";
import { fileGroup } from "@/lib/filetypes";
import { previewHref } from "@/lib/links";
import { ancestorFolders, buildTree, searchFiles, type RepoFile, type TreeNode } from "@/lib/tree";
import { cn } from "@/lib/utils";
import { groupIcon } from "../file-badge";

const ROW = "flex h-11 w-full items-center gap-1.5 rounded-md pr-2 text-left text-sm hover:bg-accent lg:h-8";
const indent = (depth: number) => ({ paddingLeft: `${0.5 + depth * 0.875}rem` });

/** The library's folders beside a previewed file, like a code review's file list: open folders, filter, jump. */
export function FileTree({ files }: { files: RepoFile[] }) {
  const current = useSearchParams().get("path") ?? "";
  const tree = useMemo(() => buildTree(files), [files]);
  const [query, setQuery] = useState("");
  const [open, setOpen] = useState(() => new Set(ancestorFolders(current)));
  const [openedFor, setOpenedFor] = useState(current);
  const list = useRef<HTMLDivElement>(null);

  // Moving to another file opens the folders above it; folders opened by hand stay open.
  if (openedFor !== current) {
    setOpenedFor(current);
    setOpen((prev) => new Set([...prev, ...ancestorFolders(current)]));
  }

  useEffect(() => {
    list.current?.querySelector('[aria-current="page"]')?.scrollIntoView({ block: "nearest" });
  }, [current]);

  const toggle = (path: string) =>
    setOpen((prev) => {
      const next = new Set(prev);
      if (!next.delete(path)) next.add(path);
      return next;
    });

  const matches = query.trim() ? searchFiles(files, query) : null;

  return (
    <nav aria-label="Files" className="flex min-h-0 flex-1 flex-col">
      <div className="p-3 pb-2">
        <div className="relative">
          <Search aria-hidden className="pointer-events-none absolute top-1/2 left-2.5 size-4 -translate-y-1/2 text-muted-foreground" />
          <Input type="search" value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Filter files…" aria-label="Filter files" className="pl-8" />
        </div>
      </div>
      <div ref={list} className="min-h-0 flex-1 overflow-y-auto px-2 pb-4">
        {matches ? (
          matches.length ? (
            <ul>
              {matches.map((f) => (
                <li key={f.path}>
                  <FileLink path={f.path} label={f.path} current={current} depth={0} />
                </li>
              ))}
            </ul>
          ) : (
            <p className="px-2 py-1 text-sm text-muted-foreground">No matching files.</p>
          )
        ) : (
          <Nodes nodes={tree} depth={0} open={open} toggle={toggle} current={current} />
        )}
      </div>
    </nav>
  );
}

function Nodes({ nodes, depth, open, toggle, current }: { nodes: TreeNode[]; depth: number; open: Set<string>; toggle: (path: string) => void; current: string }) {
  return (
    <ul>
      {nodes.map((node) =>
        node.children ? (
          <li key={node.path}>
            <button type="button" aria-expanded={open.has(node.path)} onClick={() => toggle(node.path)} className={ROW} style={indent(depth)}>
              <ChevronRight aria-hidden className={cn("size-4 shrink-0 text-muted-foreground transition-transform", open.has(node.path) && "rotate-90")} />
              <Folder aria-hidden className="size-4 shrink-0 fill-brand/20 text-brand" strokeWidth={1.75} />
              <span className="truncate">{node.name}</span>
            </button>
            {open.has(node.path) && <Nodes nodes={node.children} depth={depth + 1} open={open} toggle={toggle} current={current} />}
          </li>
        ) : (
          <li key={node.path}>
            {/* the chevron's width, so a file lines up with the folder names beside it */}
            <FileLink path={node.path} label={node.name} current={current} depth={depth} pad />
          </li>
        ),
      )}
    </ul>
  );
}

function FileLink({ path, label, current, depth, pad }: { path: string; label: string; current: string; depth: number; pad?: boolean }) {
  const here = path === current;
  return (
    // No prefetch: a long list of links would ask the server for every file page in view.
    <Link
      href={previewHref(path)}
      prefetch={false}
      aria-current={here ? "page" : undefined}
      title={path}
      className={cn(ROW, here && "bg-accent font-medium text-foreground")}
      style={indent(depth)}
    >
      {pad && <span aria-hidden className="size-4 shrink-0" />}
      {createElement(groupIcon(fileGroup(path)), { "aria-hidden": true, className: "size-4 shrink-0 text-muted-foreground", strokeWidth: 1.75 })}
      <span className="truncate">{label}</span>
    </Link>
  );
}
