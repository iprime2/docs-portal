"use client";

import { ChevronLeft, ChevronRight } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect } from "react";
import { buttonVariants } from "@/components/ui/button";
import { previewHref } from "@/lib/links";
import type { Neighbours } from "@/lib/tree";
import { cn } from "@/lib/utils";

const SWIPE = 60; // px sideways, with less than half as much up or down

/** Step to the previous or next file of the folder: buttons, the ← → keys, or a sideways swipe on a phone. */
export function FileStepper({ prev, next, index, count }: Neighbours) {
  const router = useRouter();

  useEffect(() => {
    const go = (path?: string) => path && router.push(previewHref(path));
    // keys and swipes belong to the dialog, a text field, a sideways-scrolling text preview or a zoomed image when one is in use
    const busy = (target: EventTarget | null) =>
      document.querySelector("dialog[open]") !== null ||
      (target instanceof HTMLElement && (target.isContentEditable || target.closest("input, textarea, select, pre, [data-zoomed]") !== null));

    const onKey = (e: KeyboardEvent) => {
      if (e.altKey || e.ctrlKey || e.metaKey || e.shiftKey || busy(e.target)) return;
      if (e.key === "ArrowLeft") go(prev);
      if (e.key === "ArrowRight") go(next);
    };
    let start: { x: number; y: number } | null = null;
    const onTouchStart = (e: TouchEvent) => {
      start = e.touches.length === 1 && !busy(e.target) ? { x: e.touches[0].clientX, y: e.touches[0].clientY } : null;
    };
    const onTouchEnd = (e: TouchEvent) => {
      if (!start) return;
      const dx = e.changedTouches[0].clientX - start.x;
      const dy = e.changedTouches[0].clientY - start.y;
      start = null;
      if (Math.abs(dx) >= SWIPE && Math.abs(dy) * 2 < Math.abs(dx)) go(dx > 0 ? prev : next);
    };

    window.addEventListener("keydown", onKey);
    window.addEventListener("touchstart", onTouchStart, { passive: true });
    window.addEventListener("touchend", onTouchEnd);
    return () => {
      window.removeEventListener("keydown", onKey);
      window.removeEventListener("touchstart", onTouchStart);
      window.removeEventListener("touchend", onTouchEnd);
    };
  }, [router, prev, next]);

  if (count < 2) return null;
  const step = cn(buttonVariants({ variant: "outline", size: "icon" }), "rounded-full");
  const off = cn(step, "pointer-events-none opacity-40");

  return (
    <nav aria-label="Files in this folder" className="mb-3 flex items-center justify-between gap-3 sm:mb-4">
      {prev ? (
        <Link href={previewHref(prev)} aria-label="Previous file" title="Previous file (←)" className={step}>
          <ChevronLeft className="size-5" />
        </Link>
      ) : (
        <span aria-hidden className={off}>
          <ChevronLeft className="size-5" />
        </span>
      )}
      <p className="text-sm text-muted-foreground tabular-nums">
        {index + 1} of {count}
      </p>
      {next ? (
        <Link href={previewHref(next)} aria-label="Next file" title="Next file (→)" className={step}>
          <ChevronRight className="size-5" />
        </Link>
      ) : (
        <span aria-hidden className={off}>
          <ChevronRight className="size-5" />
        </span>
      )}
    </nav>
  );
}
