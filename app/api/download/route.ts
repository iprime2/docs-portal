import type { NextRequest } from "next/server";
import { audit } from "@/lib/audit";
import { isOwnerSession } from "@/lib/auth";
import { denyPatterns, isSafePath, makeDenyMatcher } from "@/lib/paths";
import { getSource, isSourceError } from "@/lib/source";

const NO_STORE = { "Cache-Control": "private, no-store", "Referrer-Policy": "no-referrer" };

const text = (body: string, status: number) =>
  new Response(body, { status, headers: { ...NO_STORE, "Content-Type": "text/plain; charset=utf-8" } });

/**
 * Sends the owner to GitHub's short-lived download link for one listed file. The bytes never pass
 * through this server, so file size is not limited by the function response limit. Each outcome writes one
 * audit line (lib/audit.ts), which names the file only by a keyed hash.
 */
export async function GET(req: NextRequest) {
  const path = req.nextUrl.searchParams.get("path");
  if (!(await isOwnerSession())) {
    audit("download_refused", { path });
    return text("Unauthorized", 401);
  }
  // deny-listed files are never in the snapshot either: checked here only to tell "denied" from "missing"
  if (!isSafePath(path) || makeDenyMatcher(denyPatterns())(path)) {
    audit("download_denied", { path });
    return text("Not found", 404);
  }
  try {
    const source = getSource();
    const snapshot = await source.snapshot();
    if (!snapshot.files.some((f) => f.path === path)) {
      audit("download_missing", { path });
      return text("Not found", 404);
    }
    const url = await source.downloadUrl(path, snapshot);
    audit("download", { path });
    return new Response(null, { status: 302, headers: { ...NO_STORE, Location: url } });
  } catch (err) {
    // GitHub's status only: never the path, file name or download link
    audit("download_failed", { path, status: isSourceError(err) ? err.status : undefined });
    return text("Could not reach GitHub. Try again.", 502);
  }
}
