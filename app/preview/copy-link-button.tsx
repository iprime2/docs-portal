"use client";

import { Check, Link2, X } from "lucide-react";
import { useEffect, useState } from "react";
import { previewHref } from "@/lib/links";
import { actionClass } from "./more-menu";

/**
 * Copies this app's own link to the file, to open it on another device. The link still needs the owner's
 * sign-in: it is not a share link, and GitHub's download link is never copied.
 */
export function CopyLinkButton({ path }: { path: string }) {
  const [state, setState] = useState<"idle" | "copied" | "failed">("idle");

  useEffect(() => {
    if (state === "idle") return;
    const timer = setTimeout(() => setState("idle"), 2000);
    return () => clearTimeout(timer);
  }, [state]);

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(new URL(previewHref(path), location.origin).href);
      setState("copied");
    } catch {
      setState("failed"); // clipboard blocked or unavailable
    }
  };

  return (
    <>
      <button type="button" aria-label="Copy link to this file" title="Copy link" className={actionClass} onClick={copy}>
        {state === "copied" ? <Check className="size-5" /> : state === "failed" ? <X className="size-5" /> : <Link2 className="size-5" />}
        <span className="sm:sr-only">{state === "copied" ? "Link copied" : "Copy link"}</span>
      </button>
      <span role="status" className="sr-only">
        {state === "copied" ? "Link copied" : state === "failed" ? "Could not copy the link" : ""}
      </span>
    </>
  );
}
