"use client";

import { Undo2 } from "lucide-react";
import { useEffect, useRef, useState, useSyncExternalStore, type ReactNode } from "react";
import { Button } from "@/components/ui/button";
import { clearPinsWithUndo, parsePinnedFiles, parsePins, pinnedFilesSnapshot, pinsSnapshot, subscribePinnedFiles, subscribePins } from "@/lib/pins";
import { clearDevice, prefsSnapshot, setTheme, subscribePrefs, THEMES, themePref, type Theme } from "@/lib/prefs";
import { clearRecentWithUndo, parseRecent, recentSnapshot, subscribeRecent } from "@/lib/recent";
import { cn } from "@/lib/utils";

type Item = "recent" | "pins" | "device";
const CLEARED: Record<Item, string> = { recent: "Recent files cleared.", pins: "Pins cleared.", device: "This device cleared." };
const THEME_LABELS: Record<Theme, string> = { system: "System", light: "Light", dark: "Dark" };
const list = "divide-y overflow-hidden rounded-xl border bg-card text-card-foreground shadow-xs";
const row = "flex min-h-14 flex-wrap items-center justify-between gap-x-4 gap-y-2 px-4 py-3 text-sm";
const noList = () => "[]";
const plural = (n: number, word: string) => `${n} ${word}${n === 1 ? "" : "s"}`;

/**
 * What this app keeps in this browser's localStorage (lib/recent.ts, lib/pins.ts, lib/prefs.ts): counts, clearing
 * with an Undo that lasts until the next clear or leaving the page, and the appearance. Nothing here reaches the
 * server.
 */
export function DeviceSettings() {
  const recent = parseRecent(useSyncExternalStore(subscribeRecent, recentSnapshot, noList)).length;
  const folders = parsePins(useSyncExternalStore(subscribePins, pinsSnapshot, noList)).length;
  const files = parsePinnedFiles(useSyncExternalStore(subscribePinnedFiles, pinnedFilesSnapshot, noList)).length;
  const theme = themePref(useSyncExternalStore(subscribePrefs, prefsSnapshot, () => "{}"));
  const [cleared, setCleared] = useState<{ item: Item; undo: () => void } | null>(null);
  const [message, setMessage] = useState("");
  const undoButton = useRef<HTMLButtonElement>(null);
  const clearButtons = useRef<Partial<Record<Item, HTMLButtonElement | null>>>({});
  const refocus = useRef<Item | null>(null);

  // Focus follows the swap: Clear to Undo, and back to Clear after an Undo.
  useEffect(() => {
    if (cleared) undoButton.current?.focus();
    else if (refocus.current) clearButtons.current[refocus.current]?.focus();
    refocus.current = null;
  }, [cleared]);

  const clear = (item: Item, run: () => () => void) => {
    setCleared({ item, undo: run() });
    setMessage(CLEARED[item]);
  };
  const undo = () => {
    if (!cleared) return;
    cleared.undo();
    refocus.current = cleared.item;
    setCleared(null);
    setMessage("Undone.");
  };

  const action = (item: Item, label: string, run: () => () => void, disabled = false) =>
    cleared?.item === item ? (
      <span className="flex items-center gap-3">
        <span className="text-muted-foreground">Cleared.</span>
        <Button ref={undoButton} variant="outline" onClick={undo}>
          <Undo2 />
          Undo
        </Button>
      </span>
    ) : (
      <Button
        ref={(el) => void (clearButtons.current[item] = el)}
        variant="outline"
        disabled={disabled}
        onClick={() => clear(item, run)}
        className={item === "device" ? "text-destructive hover:text-destructive" : undefined}
      >
        {label}
      </Button>
    );

  return (
    <section aria-labelledby="this-device" className="mt-10 space-y-3">
      <div className="px-1">
        <h2 id="this-device" className="text-base font-semibold">
          This device
        </h2>
        <p className="text-sm text-muted-foreground">Kept only in this browser. Nothing here is sent anywhere.</p>
      </div>
      <p role="status" className="sr-only">
        {message}
      </p>
      <div className={list}>
        <Row title="Recent files" detail={recent ? plural(recent, "file") : "None"}>
          {action("recent", "Clear recent", clearRecentWithUndo, !recent)}
        </Row>
        <Row title="Pinned" detail={folders || files ? `${plural(folders, "folder")}, ${plural(files, "file")}` : "None"}>
          {action("pins", "Clear pins", clearPinsWithUndo, !folders && !files)}
        </Row>
        <div className={row}>
          <div>
            <p id="appearance" className="font-medium">
              Appearance
            </p>
            <p className="text-muted-foreground">System follows this device&apos;s light or dark setting.</p>
          </div>
          <div role="radiogroup" aria-labelledby="appearance" className="inline-flex shrink-0 rounded-lg border bg-muted p-0.5 dark:bg-input/30">
            {THEMES.map((t) => (
              <label
                key={t}
                className={cn(
                  "inline-flex h-11 min-w-18 cursor-pointer items-center justify-center rounded-md px-3.5 font-medium text-muted-foreground transition-colors hover:text-foreground",
                  "has-[:checked]:bg-background has-[:checked]:text-foreground has-[:checked]:shadow-xs has-[:focus-visible]:ring-[3px] has-[:focus-visible]:ring-ring/50 dark:has-[:checked]:bg-input/50",
                )}
              >
                <input type="radio" name="theme" value={t} checked={theme === t} onChange={() => setTheme(t)} className="sr-only" />
                {THEME_LABELS[t]}
              </label>
            ))}
          </div>
        </div>
      </div>
      <div className={cn(list, row)}>
        <div>
          <p className="font-medium">Clear this device</p>
          <p className="text-muted-foreground">Removes recent files, pins and these preferences from this browser. It does not sign you out.</p>
        </div>
        {action("device", "Clear this device", clearDevice)}
      </div>
    </section>
  );
}

function Row({ title, detail, children }: { title: string; detail: string; children: ReactNode }) {
  return (
    <div className={row}>
      <div>
        <p className="font-medium">{title}</p>
        <p className="text-muted-foreground">{detail}</p>
      </div>
      {children}
    </div>
  );
}
