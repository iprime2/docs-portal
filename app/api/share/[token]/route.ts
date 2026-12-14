import { connection, type NextRequest } from "next/server";
import { audit, type ShareRefusal } from "@/lib/audit";
import { getDownloadUrl, getSnapshot, GitHubError } from "@/lib/github";
import { denyPatterns, isSafePath, makeDenyMatcher } from "@/lib/paths";
import { openShareToken } from "@/lib/share";

const HEADERS = { "Cache-Control": "private, no-store", "Referrer-Policy": "no-referrer", "X-Robots-Tag": "noindex, nofollow" };

const text = (body: string, status: number) =>
  new Response(body, { status, headers: { ...HEADERS, "Content-Type": "text/plain; charset=utf-8" } });

/** Every refusal looks the same to the visitor; only the owner's log says why. */
function refuse(reason: ShareRefusal, path?: string) {
  audit("share_refused", { reason, path });
  return text("Not found", 404);
}

/**
 * Public: a share link, opened by anyone who has it, signed in or not (the proxy lets exactly this path
 * through). Sends them to GitHub's short-lived link for the one file and version the link names, until it
 * expires; the bytes never pass through this server. Each outcome writes one audit line, never the token,
 * the path or GitHub's link.
 */
export async function GET(_req: NextRequest, { params }: RouteContext<"/api/share/[token]">) {
  await connection(); // answer per request: never prerender a result at build time
  const opened = openShareToken((await params).token);
  if (!opened.ok) return refuse(opened.reason, opened.path);
  const { path, sha } = opened;
  if (!isSafePath(path)) return refuse("invalid");
  if (makeDenyMatcher(denyPatterns())(path)) return refuse("missing", path);
  try {
    const snapshot = await getSnapshot();
    if (!snapshot.files.some((f) => f.path === path)) return refuse("missing", path);
    if (snapshot.shas.get(path) !== sha) return refuse("changed", path); // the link shares that version only
    const url = await getDownloadUrl(path, snapshot.commit);
    audit("share_opened", { path });
    return new Response(null, { status: 302, headers: { ...HEADERS, Location: url } });
  } catch (err) {
    audit("share_failed", { path, status: err instanceof GitHubError ? err.status : undefined });
    return text("Could not reach GitHub. Try again.", 502);
  }
}
