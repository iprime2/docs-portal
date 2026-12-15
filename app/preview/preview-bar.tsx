"use client";

import { Download } from "lucide-react";
import { useSearchParams } from "next/navigation";
import { useMemo } from "react";
import { buttonVariants } from "@/components/ui/button";
import type { OwnerAccount } from "@/lib/account";
import { mimeType, previewKind } from "@/lib/filetypes";
import { browseHref, parentDir } from "@/lib/links";
import { baseName, type RepoFile } from "@/lib/tree";
import { cn } from "@/lib/utils";
import { AppBar } from "../app-bar";
import { DownloadLink } from "../download-link";
import { CopyLinkButton } from "./copy-link-button";
import { MoreMenu } from "./more-menu";
import { PinFileButton } from "./pin-file-button";
import { PrintButton } from "./print-button";
import { ShareButton } from "./share-button";
import { ShareLinkButton } from "./share-link-button";
import { ToolsDialog } from "./tools-dialog";

/**
 * The preview's bar, in the layout so it spans the page above the file list. It reads the file from the URL and
 * offers actions only for a listed file; the page and the download route check the path again. `files` is null
 * when GitHub could not be reached: then the bar trusts the URL, as the page does. Keyed by the path, so the
 * actions start fresh for each file. `sharing`: SHARE_SECRET is set, so "Share a link" is offered. `account`: the
 * layout's `ownerAccount()`, for the account menu that ends every bar, this one and the not-found one included.
 */
export function PreviewBar({ files, sharing, account }: { files: RepoFile[] | null; sharing: boolean; account: Promise<OwnerAccount | null> }) {
  const path = useSearchParams().get("path");
  const listed = useMemo(() => files && new Set(files.map((f) => f.path)), [files]);
  if (!path) return null;
  if (listed && !listed.has(path)) {
    // no actions (not even AppBar's default ones), and no echo of a name the library does not have
    return <AppBar key={path} title="File not found" back={{ href: browseHref(parentDir(path)), label: "Back to folder" }} actions={false} account={account} />;
  }
  const mime = mimeType(path);
  const kind = previewKind(path);
  const printable = kind === "pdf" || kind === "image";

  return (
    <AppBar
      key={path}
      title={baseName(path)}
      back={{ href: browseHref(parentDir(path)), label: "Back to folder" }}
      account={account}
      actions={
        <>
          <MoreMenu>
            <PinFileButton path={path} />
            <ShareButton path={path} mime={mime} />
            {printable && <PrintButton path={path} mime={mime} />}
            <CopyLinkButton path={path} />
            {sharing && <ShareLinkButton path={path} />}
            {printable && <ToolsDialog path={path} />}
          </MoreMenu>
          <DownloadLink path={path} label="Download" className={cn(buttonVariants(), "ml-1 max-sm:w-11 max-sm:px-0")}>
            <Download />
            <span className="max-sm:sr-only">Download</span>
          </DownloadLink>
        </>
      }
    />
  );
}
