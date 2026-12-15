import type { NextRequest } from "next/server";
import { audit } from "@/lib/audit";
import { isOwnerSession } from "@/lib/auth";
import { denyPatterns, isSafePath, makeDenyMatcher } from "@/lib/paths";
import { createShareToken, isShareHours, sharingEnabled } from "@/lib/share";
import { getSource } from "@/lib/source";

const NO_STORE = { "Cache-Control": "private, no-store", "Referrer-Policy": "no-referrer" };

const text = (body: string, status: number) =>
  new Response(body, { status, headers: { ...NO_STORE, "Content-Type": "text/plain; charset=utf-8" } });

/**
 * The origin of this site's own page that sent the request, or null for any other (cross-site) sender.
 * Browsers always send Origin on a POST and a page can't forge it; it must name the host the request was
 * sent to (Vercel's X-Forwarded-Host, else Host), as Next.js checks for server actions. Stricter than
 * those: a request without Origin is refused too.
 */
function siteOrigin(req: NextRequest): string | null {
  const origin = req.headers.get("origin");
  const host = req.headers.get("x-forwarded-host")?.split(",")[0].trim() || req.headers.get("host");
  if (!origin || !host) return null;
  try {
    const url = new URL(origin);
    return url.origin === origin && (url.protocol === "https:" || url.protocol === "http:") && url.host === host ? origin : null;
  } catch {
    return null;
  }
}

/**
 * Owner only: makes a share link to one listed file, for 1, 24 or 168 hours, and answers
 * `{ url, expires }` (expires in epoch milliseconds). The proxy refuses everyone else first; this checks the
 * sender and the session again. Each link made writes a `share_created` audit line.
 */
export async function POST(req: NextRequest) {
  if (!sharingEnabled()) return text("Not found", 404);
  const origin = siteOrigin(req);
  if (!origin) return text("Forbidden", 403);
  if (!(await isOwnerSession())) return text("Unauthorized", 401);
  let body: unknown;
  try {
    body = await req.json();
  } catch {
    return text("Bad request", 400);
  }
  const { path, hours } = (body && typeof body === "object" && !Array.isArray(body) ? body : {}) as Record<string, unknown>;
  if (!isShareHours(hours)) return text("Bad request", 400);
  if (!isSafePath(path) || makeDenyMatcher(denyPatterns())(path)) return text("Not found", 404);
  try {
    const snapshot = await getSource().snapshot();
    const sha = snapshot.shas.get(path);
    if (!sha || !snapshot.files.some((f) => f.path === path)) return text("Not found", 404);
    const { token, expires } = createShareToken(path, sha, hours);
    audit("share_created", { path, hours });
    return Response.json({ url: `${origin}/api/share/${token}`, expires }, { headers: NO_STORE });
  } catch {
    return text("Could not reach GitHub. Try again.", 502);
  }
}
