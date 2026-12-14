"use client";

import { Send, X } from "lucide-react";
import { useId, useRef, useState } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { actionClass } from "./more-menu";

/** The server accepts exactly these (lib/share.ts). */
const LIFETIMES = [
  { hours: 1, label: "1 hour" },
  { hours: 24, label: "24 hours" },
  { hours: 168, label: "7 days" },
];

type State =
  | { status: "choose" | "busy" }
  | { status: "failed"; message: string }
  | { status: "made"; url: string; until: string; copied: boolean };

async function copy(text: string) {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    return false; // blocked, or the tap's permission ran out while the link was made (iOS): one more tap copies it
  }
}

/**
 * Makes an expiring link to this file that anyone can open without signing in, then copies it. Shown only
 * when SHARE_SECRET is set; the server checks the owner, the sending site and the file again.
 */
export function ShareLinkButton({ path }: { path: string }) {
  const panel = useRef<HTMLDialogElement>(null);
  const titleId = useId();
  const [state, setState] = useState<State>({ status: "choose" });

  const make = async (hours: number) => {
    setState({ status: "busy" });
    let made: { url: string; expires: number } | undefined;
    let status = 0; // 0: offline, or an answer that is not the link
    try {
      const res = await fetch("/api/share", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ path, hours }) });
      status = res.status;
      if (res.ok) made = await res.json();
    } catch {
      status = 0;
    }
    if (!made || typeof made.url !== "string" || typeof made.expires !== "number") {
      const message =
        status === 404
          ? "This file can't be shared: it is no longer in the library."
          : status === 401
            ? "Your sign-in has ended. Reload the page to sign in again."
            : "Could not make a link. Try again.";
      setState({ status: "failed", message });
      return;
    }
    const until = new Date(made.expires).toLocaleString(undefined, { dateStyle: "medium", timeStyle: "short" });
    setState({ status: "made", url: made.url, until, copied: await copy(made.url) });
  };

  return (
    <>
      <button type="button" title="Share a link" className={actionClass} onClick={() => panel.current?.showModal()}>
        <Send className="size-5" />
        <span className="sm:sr-only">Share a link</span>
      </button>
      <dialog
        ref={panel}
        aria-labelledby={titleId}
        onClose={() => setState({ status: "choose" })}
        // a tap on the dimmed area outside the panel closes it
        onClick={(e) => e.target === e.currentTarget && e.currentTarget.close()}
        className="m-auto max-h-[90dvh] w-full max-w-md flex-col overflow-hidden rounded-t-xl border bg-background text-foreground shadow-lg backdrop:bg-black/40 open:flex max-sm:mb-0 max-sm:max-w-none sm:rounded-xl"
      >
        <div className="flex items-center justify-between border-b py-1 pr-1 pl-4">
          <h2 id={titleId} className="text-base font-semibold">
            Share a link
          </h2>
          <Button variant="ghost" size="icon" aria-label="Close" onClick={() => panel.current?.close()}>
            <X />
          </Button>
        </div>
        <div className="flex flex-col gap-3 overflow-y-auto p-4 pb-[calc(1rem+env(safe-area-inset-bottom))] text-sm">
          {state.status !== "made" && (
            <>
              <p>Anyone with the link can open this file, without signing in, until it expires. It works for:</p>
              <div className="grid grid-cols-3 gap-2" aria-busy={state.status === "busy"}>
                {LIFETIMES.map(({ hours, label }) => (
                  <Button key={hours} variant="outline" disabled={state.status === "busy"} onClick={() => make(hours)}>
                    {label}
                  </Button>
                ))}
              </div>
            </>
          )}
          {/* one live region for every state, so screen readers hear each change */}
          <p role="status" className="font-medium empty:hidden">
            {state.status === "made"
              ? `${state.copied ? "Link copied" : "Link ready"} — works until ${state.until}`
              : state.status === "busy"
                ? "Making the link…"
                : state.status === "failed"
                  ? state.message
                  : ""}
          </p>
          {state.status === "made" && (
            <>
              <Input readOnly aria-label="Share link" value={state.url} onFocus={(e) => e.currentTarget.select()} className="h-11" />
              {!state.copied && <Button onClick={async () => setState({ ...state, copied: await copy(state.url) })}>Copy link</Button>}
              <p>
                Anyone with this link can open the file until then. You can&apos;t take back one link; changing SHARE_SECRET
                cancels all of them.
              </p>
            </>
          )}
          <p className="text-xs text-muted-foreground">
            The link opens a page with one button, Open the file. Tapping it sends the person to GitHub&apos;s own download
            link, which shows your GitHub username, the documents repository&apos;s name and the file&apos;s path. Every tap
            is logged; a chat app that previews the link sees only that page.
          </p>
        </div>
      </dialog>
    </>
  );
}
