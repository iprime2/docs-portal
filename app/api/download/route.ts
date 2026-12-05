import type { NextRequest } from "next/server";
import { isOwnerSession } from "@/lib/auth";
import { getDownloadUrl, getSnapshot, GitHubError } from "@/lib/github";
import { isSafePath } from "@/lib/paths";

const NO_STORE = { "Cache-Control": "private, no-store", "Referrer-Policy": "no-referrer" };

const text = (body: string, status: number) =>
  new Response(body, { status, headers: { ...NO_STORE, "Content-Type": "text/plain; charset=utf-8" } });

/**
 * Sends the owner to GitHub's short-lived download link for one listed file. The bytes never pass
 * through this server, so file size is not limited by the function response limit.
 */
export async function GET(req: NextRequest) {
  if (!(await isOwnerSession())) return text("Unauthorized", 401);
  const path = req.nextUrl.searchParams.get("path");
  if (!isSafePath(path)) return text("Not found", 404);
  try {
    const snapshot = await getSnapshot();
    if (!snapshot.files.some((f) => f.path === path)) return text("Not found", 404);
    const url = await getDownloadUrl(path, snapshot.commit);
    return new Response(null, { status: 302, headers: { ...NO_STORE, Location: url } });
  } catch (err) {
    // log the status only: never the path, file name or download link
    console.error("download failed", err instanceof GitHubError ? err.status : "unexpected error");
    return text("Could not reach GitHub. Try again.", 502);
  }
}
