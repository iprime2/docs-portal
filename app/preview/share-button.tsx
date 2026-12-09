"use client";

import { LoaderCircle, Share2, X } from "lucide-react";
import { useEffect, useState, useSyncExternalStore } from "react";
import { fetchFile } from "@/lib/save";
import { baseName } from "@/lib/tree";
import { cn } from "@/lib/utils";
import { actionClass } from "./more-menu";

type State = { status: "idle" | "busy" | "failed" } | { status: "ready"; file: File };

const subscribe = () => () => {};

/** Whether this browser can share a file of this name and type (most phones yes, most desktops no). */
function canShareFile(name: string, type: string) {
  try {
    return typeof navigator.canShare === "function" && navigator.canShare({ files: [new File([""], name, { type })] });
  } catch {
    return false;
  }
}

/**
 * Opens the device's share sheet with the file itself attached, never a link. The bytes come the way
 * downloads do. If the fetch outlives the tap (iOS Safari then refuses with NotAllowedError), the fetched
 * file waits for one more tap.
 */
export function ShareButton({ path, mime }: { path: string; mime: string }) {
  const name = baseName(path);
  const supported = useSyncExternalStore(subscribe, () => canShareFile(name, mime), () => false);
  const [state, setState] = useState<State>({ status: "idle" });

  useEffect(() => {
    if (state.status !== "failed") return;
    const timer = setTimeout(() => setState({ status: "idle" }), 3000);
    return () => clearTimeout(timer);
  }, [state]);

  if (!supported) return null;

  const share = async () => {
    if (state.status === "busy") return;
    let file = state.status === "ready" ? state.file : null;
    const fetched = !file;
    try {
      if (!file) {
        setState({ status: "busy" });
        file = new File([await fetchFile(path, mime)], name, { type: mime });
      }
      await navigator.share({ files: [file] });
      setState({ status: "idle" });
    } catch (err) {
      const reason = err instanceof DOMException ? err.name : "";
      if (reason === "AbortError") setState({ status: "idle" }); // closed the share sheet
      else if (reason === "NotAllowedError" && fetched && file) setState({ status: "ready", file });
      else setState({ status: "failed" });
    }
  };

  const { status } = state;
  const label = { idle: "Share", busy: "Getting file…", ready: "Tap to share", failed: "Could not share" }[status];
  return (
    <>
      <button
        type="button"
        title={label}
        aria-busy={status === "busy"}
        className={cn(actionClass, status === "ready" && "text-foreground ring-2 ring-ring")}
        onClick={share}
      >
        {status === "busy" ? <LoaderCircle className="size-5 animate-spin" /> : status === "failed" ? <X className="size-5" /> : <Share2 className="size-5" />}
        <span className="sm:sr-only">{label}</span>
      </button>
      <span role="status" className="sr-only">
        {status === "ready" ? "The file is ready: press the button again to share it" : status === "failed" ? "Could not share the file" : ""}
      </span>
    </>
  );
}
