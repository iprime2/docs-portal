import { File, FileArchive, FileImage, FileSpreadsheet, FileText, Folder, type LucideIcon } from "lucide-react";
import { fileGroup, type FileGroup } from "@/lib/filetypes";
import { cn } from "@/lib/utils";

const STYLE: Record<FileGroup, { icon: LucideIcon; tint: string }> = {
  pdf: { icon: FileText, tint: "bg-red-500/10 text-red-600 dark:text-red-400" },
  image: { icon: FileImage, tint: "bg-violet-500/10 text-violet-600 dark:text-violet-400" },
  doc: { icon: FileText, tint: "bg-sky-500/10 text-sky-600 dark:text-sky-400" },
  sheet: { icon: FileSpreadsheet, tint: "bg-emerald-500/10 text-emerald-600 dark:text-emerald-400" },
  archive: { icon: FileArchive, tint: "bg-amber-500/12 text-amber-600 dark:text-amber-400" },
  other: { icon: File, tint: "bg-muted text-muted-foreground" },
};

/** The file's extension in upper case, or "" when it has none. */
export function extensionLabel(name: string): string {
  const dot = name.lastIndexOf(".");
  return dot > 0 ? name.slice(dot + 1).toUpperCase() : "";
}

/** A tinted icon tile per kind of file, so types can be told apart at a glance. */
export function FileBadge({ name, className }: { name: string; className?: string }) {
  return <GroupBadge group={fileGroup(name)} className={className} />;
}

/** The same tile for a whole type of file. */
export function GroupBadge({ group, className }: { group: FileGroup; className?: string }) {
  const { icon: Icon, tint } = STYLE[group];
  return (
    <span aria-hidden className={cn("flex size-10 shrink-0 items-center justify-center rounded-lg", tint, className)}>
      <Icon className="size-5" strokeWidth={1.75} />
    </span>
  );
}

export function FolderBadge({ className }: { className?: string }) {
  return (
    <span aria-hidden className={cn("flex size-10 shrink-0 items-center justify-center rounded-lg bg-brand-soft text-brand", className)}>
      <Folder className="size-5 fill-brand/20" strokeWidth={1.75} />
    </span>
  );
}

export const groupIcon = (group: FileGroup) => STYLE[group].icon;
