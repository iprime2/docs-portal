import { connection, type NextRequest } from "next/server";
import { audit, type ShareRefusal } from "@/lib/audit";
import { denyPatterns, isSafePath, makeDenyMatcher } from "@/lib/paths";
import { openShareToken } from "@/lib/share";
import { getSource, isSourceError } from "@/lib/source";

const HEADERS = { "Cache-Control": "private, no-store", "Referrer-Policy": "no-referrer", "X-Robots-Tag": "noindex, nofollow" };

const text = (body: string, status: number) =>
  new Response(body, { status, headers: { ...HEADERS, "Content-Type": "text/plain; charset=utf-8" } });

/** Every refusal looks the same to the visitor; only the owner's log says why. */
function refuse(reason: ShareRefusal, path?: string) {
  audit("share_refused", { reason, path });
  return text("Not found", 404);
}

type Context = RouteContext<"/api/share/[token]">;

/** The checks that need no GitHub call: a link this app made, not expired, naming a safe path that is not denied. */
async function check({ params }: Context): Promise<{ path: string; sha: string } | Response> {
  await connection(); // answer per request: never prerender a result at build time
  const opened = openShareToken((await params).token);
  if (!opened.ok) return refuse(opened.reason, opened.path);
  if (!isSafePath(opened.path)) return refuse("invalid");
  if (makeDenyMatcher(denyPatterns())(opened.path)) return refuse("missing", opened.path);
  return opened;
}

// Says nothing about the file, its owner or where it is kept. No script; the form has no action, so it posts back
// to this same link. Its own CSP is in next.config.ts.
const PAGE = `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="color-scheme" content="light dark">
<title>Shared file</title>
<style>body{font:1rem/1.5 system-ui,sans-serif;max-width:28rem;margin:20vh auto;padding:0 1rem;text-align:center}button{font:inherit;min-height:44px;padding:0 1.5rem}</style>
</head>
<body>
<p>A file was shared with you.</p>
<form method="post"><button type="submit">Open the file</button></form>
</body>
</html>
`;

/**
 * Public: what a share link opens, for anyone who has it, signed in or not (the proxy lets exactly this path
 * through). A page with one button, after the checks that need no GitHub call; nothing is logged as an open.
 * Chat apps' link previews and mail scanners follow links with GET (Next.js answers HEAD with this too), so they
 * get this page, never the file. A link that fails a check gets the same 404 as every refusal.
 */
export async function GET(_req: NextRequest, ctx: Context) {
  const ok = await check(ctx);
  if (ok instanceof Response) return ok;
  return new Response(PAGE, { headers: { ...HEADERS, "Content-Type": "text/html; charset=utf-8" } });
}

/**
 * The page's button. Sends the person to GitHub's short-lived link for the one file and version the link names,
 * while the file is still listed at that version; the bytes never pass through this server. Each outcome writes
 * one audit line, never the token, the path or GitHub's link.
 */
export async function POST(_req: NextRequest, ctx: Context) {
  const ok = await check(ctx);
  if (ok instanceof Response) return ok;
  const { path, sha } = ok;
  try {
    const source = getSource();
    const snapshot = await source.snapshot();
    if (!snapshot.files.some((f) => f.path === path)) return refuse("missing", path);
    if (snapshot.shas.get(path) !== sha) return refuse("changed", path); // the link shares that version only
    const url = await source.downloadUrl(path, snapshot);
    audit("share_opened", { path });
    return new Response(null, { status: 302, headers: { ...HEADERS, Location: url } });
  } catch (err) {
    audit("share_failed", { path, status: isSourceError(err) ? err.status : undefined });
    return text("Could not reach GitHub. Try again.", 502);
  }
}
