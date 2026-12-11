"use client";

import { Download } from "lucide-react";
import { useSearchParams } from "next/navigation";
import { buttonVariants } from "@/components/ui/button";
import { mimeType, previewKind } from "@/lib/filetypes";
import { browseHref, parentDir } from "@/lib/links";
import { baseName } from "@/lib/tree";
import { cn } from "@/lib/utils";
import { AppBar } from "../app-bar";
import { DownloadLink } from "../download-link";
import { CopyLinkButton } from "./copy-link-button";
import { MoreMenu } from "./more-menu";
import { PinFileButton } from "./pin-file-button";
import { PrintButton } from "./print-button";
import { ShareButton } from "./share-button";
import { ToolsDialog } from "./tools-dialog";

/**
 * The preview's bar, in the layout so it spans the page above the file list. It reads the file from the URL;
 * the page checks the path. Keyed by the path, so the actions start fresh for each file.
 */
export function PreviewBar() {
  const path = useSearchParams().get("path");
  if (!path) return null;
  const mime = mimeType(path);
  const kind = previewKind(path);
  const printable = kind === "pdf" || kind === "image";

  return (
    <AppBar
      key={path}
      title={baseName(path)}
      back={{ href: browseHref(parentDir(path)), label: "Back to folder" }}
      actions={
        <>
          <MoreMenu>
            <PinFileButton path={path} />
            <ShareButton path={path} mime={mime} />
            {printable && <PrintButton path={path} mime={mime} />}
            <CopyLinkButton path={path} />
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
