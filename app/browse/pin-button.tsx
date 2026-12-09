"use client";

import { Pin, PinOff } from "lucide-react";
import { useSyncExternalStore } from "react";
import { Button } from "@/components/ui/button";
import { parsePins, pinsSnapshot, subscribePins, togglePin } from "@/lib/pins";

/** Pins this folder to the home page, or unpins it. */
export function PinButton({ dir }: { dir: string }) {
  const raw = useSyncExternalStore(subscribePins, pinsSnapshot, () => "[]");
  const pinned = parsePins(raw).includes(dir);
  return (
    <Button variant="outline" onClick={() => togglePin(dir)} aria-pressed={pinned} title={pinned ? "Unpin from home" : "Pin to home"} className="shrink-0">
      {pinned ? <PinOff className="size-4" /> : <Pin className="size-4" />}
      {pinned ? "Unpin" : "Pin"}
    </Button>
  );
}
