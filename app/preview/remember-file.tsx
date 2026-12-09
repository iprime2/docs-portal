"use client";

import { useEffect } from "react";
import { rememberRecent } from "@/lib/recent";

/** Adds the opened file to this device's recent list (see lib/recent.ts). */
export function RememberFile({ path }: { path: string }) {
  useEffect(() => rememberRecent(path), [path]);
  return null;
}
