"use client";

import { useLayoutEffect } from "react";
import { applyTheme, subscribePrefs, themePref } from "@/lib/prefs";

/**
 * Keeps <html>'s `data-theme` in step with this browser's choice when it changes here or in another tab. The script
 * in the layout's <head> sets it before the first paint; this also puts it back after `next dev`'s Strict Mode
 * remount, which resets <html>'s attributes.
 */
export function ThemeSync() {
  useLayoutEffect(() => {
    const apply = () => applyTheme(themePref());
    apply();
    return subscribePrefs(apply);
  }, []);
  return null;
}
