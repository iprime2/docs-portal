"use client";

import { useEffect } from "react";

/** "/" jumps to the search box named `q` from anywhere on the page; Esc leaves it. Keyboards only. */
export function SearchShortcut() {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const box = document.querySelector<HTMLInputElement>('input[name="q"]');
      if (!box) return;
      if (e.key === "Escape" && document.activeElement === box) {
        box.blur();
        return;
      }
      if (e.key !== "/" || e.ctrlKey || e.metaKey || e.altKey || e.defaultPrevented) return;
      const target = e.target as HTMLElement | null;
      if (target?.closest("input, textarea, select, [contenteditable=''], [contenteditable='true']") || document.querySelector("dialog[open]")) return;
      e.preventDefault(); // keep the "/" out of the box
      box.focus();
      box.select();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);
  return null;
}
