"use client";

import { LoaderCircle, Printer, X } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { fetchFile } from "@/lib/save";
import { baseName } from "@/lib/tree";
import { actionClass } from "./more-menu";

type Job = { frame: HTMLIFrameElement; url: string };

function cleanUp(job: Job | null) {
  if (!job) return;
  job.frame.remove();
  URL.revokeObjectURL(job.url);
}

/** Loads the file into a hidden frame: a PDF as itself, an image in a one-page document sized to the page. */
async function loadFrame(frame: HTMLIFrameElement, url: string, isPdf: boolean, name: string) {
  const loaded = new Promise((resolve) => frame.addEventListener("load", resolve, { once: true }));
  if (isPdf) frame.src = url;
  else
    frame.srcdoc = `<!doctype html><style>@page{margin:10mm}html,body{margin:0;height:100%}img{display:block;width:100%;height:100%;object-fit:contain}</style><img src="${url}" alt="">`;
  document.body.append(frame);
  await Promise.race([loaded, new Promise((resolve) => setTimeout(resolve, 10_000))]);
  const doc = frame.contentDocument;
  if (!isPdf && doc) {
    doc.title = name;
    await doc.querySelector("img")?.decode();
  }
}

/**
 * Opens the browser's print dialog for a PDF or an image, from a hidden frame on a blob: URL (the bytes come
 * the way downloads do). The frame stays until the next print or leaving the page, as some browsers still
 * read it while their dialog is open. Where the frame cannot print, the file opens in a new tab instead.
 */
export function PrintButton({ path, mime }: { path: string; mime: string }) {
  const [status, setStatus] = useState<"idle" | "busy" | "failed">("idle");
  const job = useRef<Job | null>(null);

  useEffect(() => () => cleanUp(job.current), []);
  useEffect(() => {
    if (status !== "failed") return;
    const timer = setTimeout(() => setStatus("idle"), 3000);
    return () => clearTimeout(timer);
  }, [status]);

  const print = async () => {
    if (status === "busy") return;
    setStatus("busy");
    let url: string | undefined;
    try {
      url = URL.createObjectURL(await fetchFile(path, mime));
      cleanUp(job.current);
      const frame = document.createElement("iframe");
      frame.title = "Print";
      frame.tabIndex = -1;
      frame.setAttribute("aria-hidden", "true");
      frame.style.cssText = "position:fixed;right:0;bottom:0;width:0;height:0;border:0";
      job.current = { frame, url };
      await loadFrame(frame, url, mime === "application/pdf", baseName(path));
      try {
        frame.contentWindow!.focus();
        frame.contentWindow!.print();
      } catch {
        window.open(url, "_blank", "noopener");
      }
      setStatus("idle");
    } catch {
      if (url && job.current?.url !== url) URL.revokeObjectURL(url);
      setStatus("failed");
    }
  };

  const label = { idle: "Print", busy: "Getting file…", failed: "Could not print" }[status];
  return (
    <>
      <button type="button" title={label} aria-busy={status === "busy"} className={actionClass} onClick={print}>
        {status === "busy" ? <LoaderCircle className="size-5 animate-spin" /> : status === "failed" ? <X className="size-5" /> : <Printer className="size-5" />}
        <span className="sm:sr-only">{label}</span>
      </button>
      <span role="status" className="sr-only">
        {status === "failed" ? "Could not print the file" : ""}
      </span>
    </>
  );
}
