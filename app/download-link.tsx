"use client";

import { useState, type ReactNode } from "react";
import { downloadHref } from "@/lib/links";
import { saveBlob } from "@/lib/save";
import { baseName } from "@/lib/tree";

/**
 * Downloads through fetch and saves the blob, so GitHub's token-carrying link never reaches the address
 * bar or history (GitHub shows images and text inline, which a plain link would navigate to). The href
 * keeps a working link before the page's script has loaded.
 */
export function DownloadLink({ path, className, children, label }: { path: string; className?: string; children: ReactNode; label?: string }) {
  const [busy, setBusy] = useState(false);

  async function download(event: React.MouseEvent) {
    event.preventDefault();
    if (busy) return;
    setBusy(true);
    try {
      const res = await fetch(downloadHref(path));
      if (res.status === 401) return location.reload(); // sends the visitor to sign in
      if (!res.ok) throw new Error(String(res.status));
      saveBlob(await res.blob(), baseName(path));
    } catch {
      alert("Could not download the file. Try again.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <a href={downloadHref(path)} onClick={download} aria-busy={busy} aria-label={label} className={className}>
      {busy ? <span className="animate-pulse">{children}</span> : children}
    </a>
  );
}
