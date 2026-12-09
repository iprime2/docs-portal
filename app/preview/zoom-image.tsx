"use client";

import { Minus, Plus } from "lucide-react";
import { useEffect, useRef, useState, type PointerEvent as ReactPointerEvent } from "react";
import { Button } from "@/components/ui/button";
import { clampView, FIT, MAX_SCALE, MIN_SCALE, zoomAt, type View } from "@/lib/zoom";

const STEP = 1.5;
const DOUBLE_TAP_MS = 300;

/**
 * An image preview that zooms: pinch, double-tap or double-click, a trackpad pinch or Ctrl+wheel, or the
 * buttons. Drag to pan once zoomed. While zoomed, `data-zoomed` tells the file stepper that sideways swipes
 * pan the image instead of changing file.
 */
export function ZoomImage({ src }: { src?: string }) {
  const frame = useRef<HTMLDivElement>(null);
  const [view, setView] = useState<View>(FIT);
  const pointers = useRef(new Map<number, { x: number; y: number }>());
  const pinch = useRef<{ dist: number; view: View } | null>(null);
  const lastTap = useRef<{ t: number; x: number; y: number } | null>(null);
  const zoomed = view.scale > MIN_SCALE;

  /** Frame size and a client point measured from the frame's centre. */
  const measure = (cx = 0, cy = 0) => {
    const r = frame.current!.getBoundingClientRect();
    return { w: r.width, h: r.height, fx: cx - r.left - r.width / 2, fy: cy - r.top - r.height / 2, centre: { x: r.left + r.width / 2, y: r.top + r.height / 2 } };
  };
  const zoomTo = (scale: number, cx?: number, cy?: number) =>
    setView((v) => {
      const m = measure(cx, cy);
      return cx === undefined ? zoomAt(v, scale, 0, 0, m.w, m.h) : zoomAt(v, scale, m.fx, m.fy, m.w, m.h);
    });

  // A trackpad pinch arrives as a wheel event with ctrlKey; it needs a non-passive listener to stop page zoom.
  useEffect(() => {
    const el = frame.current;
    if (!el) return;
    const onWheel = (e: WheelEvent) => {
      if (!e.ctrlKey) return;
      e.preventDefault();
      const r = el.getBoundingClientRect();
      setView((v) => zoomAt(v, v.scale * Math.exp(-e.deltaY / 100), e.clientX - r.left - r.width / 2, e.clientY - r.top - r.height / 2, r.width, r.height));
    };
    el.addEventListener("wheel", onWheel, { passive: false });
    return () => el.removeEventListener("wheel", onWheel);
  }, []);

  const onPointerDown = (e: ReactPointerEvent) => {
    frame.current?.setPointerCapture(e.pointerId);
    pointers.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (pointers.current.size === 2) {
      const [a, b] = [...pointers.current.values()];
      pinch.current = { dist: Math.hypot(a.x - b.x, a.y - b.y), view };
    }
  };

  const onPointerMove = (e: ReactPointerEvent) => {
    const before = pointers.current.get(e.pointerId);
    if (!before) return;
    const now = { x: e.clientX, y: e.clientY };
    pointers.current.set(e.pointerId, now);
    const m = measure();
    if (pointers.current.size === 2 && pinch.current) {
      const [a, b] = [...pointers.current.values()];
      const scale = (pinch.current.view.scale * Math.hypot(a.x - b.x, a.y - b.y)) / pinch.current.dist;
      const mid = { x: (a.x + b.x) / 2 - m.centre.x, y: (a.y + b.y) / 2 - m.centre.y };
      setView((v) => zoomAt(v, scale, mid.x, mid.y, m.w, m.h));
    } else if (pointers.current.size === 1 && zoomed) {
      setView((v) => clampView({ ...v, x: v.x + now.x - before.x, y: v.y + now.y - before.y }, m.w, m.h));
    }
  };

  const onPointerUp = (e: ReactPointerEvent) => {
    const start = pointers.current.get(e.pointerId);
    pointers.current.delete(e.pointerId);
    if (pointers.current.size < 2) pinch.current = null;
    if (!start || pointers.current.size > 0) return;
    // two quick taps or clicks in the same place: zoom in there, or back to fit
    const tap = { t: e.timeStamp, x: e.clientX, y: e.clientY };
    const prev = lastTap.current;
    if (prev && tap.t - prev.t < DOUBLE_TAP_MS && Math.hypot(tap.x - prev.x, tap.y - prev.y) < 30) {
      lastTap.current = null;
      if (zoomed) setView(FIT);
      else zoomTo(2.5, tap.x, tap.y);
    } else {
      lastTap.current = tap;
    }
  };

  return (
    <div className="flex flex-col items-center gap-2">
      <div
        ref={frame}
        data-zoomed={zoomed || undefined}
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={onPointerUp}
        onPointerCancel={onPointerUp}
        // sideways swipes and vertical scrolling stay with the page until the image is zoomed
        style={{ touchAction: zoomed ? "none" : "pan-y" }}
        className="w-fit max-w-full overflow-hidden rounded-xl border shadow-sm select-none"
      >
        {/* eslint-disable-next-line @next/next/no-img-element -- a local blob: URL, not an optimisable remote image */}
        <img
          src={src}
          alt=""
          draggable={false}
          style={{ transform: `translate(${view.x}px, ${view.y}px) scale(${view.scale})` }}
          className={`block max-h-[80dvh] w-auto max-w-full object-contain ${zoomed ? "cursor-grab active:cursor-grabbing" : "cursor-zoom-in"}`}
        />
      </div>
      <div className="flex items-center gap-1" role="group" aria-label="Zoom">
        <Button variant="ghost" size="icon" aria-label="Zoom out" disabled={!zoomed} onClick={() => zoomTo(view.scale / STEP)}>
          <Minus className="size-5" />
        </Button>
        <button type="button" onClick={() => setView(FIT)} disabled={!zoomed} aria-label="Fit to screen" className="h-11 min-w-14 rounded-md text-sm text-muted-foreground tabular-nums disabled:opacity-100">
          {Math.round(view.scale * 100)}%
        </button>
        <Button variant="ghost" size="icon" aria-label="Zoom in" disabled={view.scale >= MAX_SCALE} onClick={() => zoomTo(view.scale * STEP)}>
          <Plus className="size-5" />
        </Button>
      </div>
    </div>
  );
}
