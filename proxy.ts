import type { NextAuthRequest } from "next-auth";
import { NextResponse, type NextFetchEvent, type NextRequest } from "next/server";
import { auth } from "@/lib/auth";
import { isOwner } from "@/lib/owner";

/** First gate: anyone but the owner is sent to sign in (pages) or refused (API). Pages and route handlers check again. */
// The event is typed so that Auth.js picks its proxy (middleware) form, which proxy() below calls with it.
// eslint-disable-next-line @typescript-eslint/no-unused-vars
const gate = auth((req: NextAuthRequest, _event: NextFetchEvent) => {
  if (isOwner(req.auth?.githubId)) return NextResponse.next();
  if (req.nextUrl.pathname.startsWith("/api/")) {
    return new NextResponse("Unauthorized", { status: 401, headers: { "Cache-Control": "no-store" } });
  }
  const signIn = new URL("/signin", req.url);
  signIn.searchParams.set("callbackUrl", req.nextUrl.pathname + req.nextUrl.search);
  return NextResponse.redirect(signIn);
});

/** Auth.js's session cookie, and the chunks it splits a large one into; `__Secure-` on https. */
const SESSION_COOKIE = /^(?:__Secure-)?authjs\.session-token(?:\.\d+)?=/;

/**
 * Auth.js's check above sets the session cookie again on every answer (the 7 days start over: lib/auth.ts). Only a
 * page load the browser makes for the user keeps it; every other answer loses it. Next.js prefetches links in the
 * background (the bar's as a page loads, the account menu's as it opens) and the app makes its own fetch calls: one
 * sent before Sign out but answered after it would set the cookie again and undo the sign-out. A speculative page
 * load (`Sec-Purpose`, a prefetch or prerender) loses it too. A browser that sends no `Sec-Fetch-Dest` gets no
 * renewal: its sign-in ends 7 days after it began. e2e/fake/account.spec.ts holds such an answer until after Sign out.
 */
export async function proxy(req: NextRequest, event: NextFetchEvent) {
  const res = await gate(req, event);
  if (!res || (req.headers.get("sec-fetch-dest") === "document" && !req.headers.has("sec-purpose"))) return res;
  const kept = res.headers.getSetCookie().filter((cookie) => !SESSION_COOKIE.test(cookie));
  res.headers.delete("set-cookie");
  for (const cookie of kept) res.headers.append("set-cookie", cookie);
  return res;
}

// Public: the sign-in routes and page, the health check, a share link (`/api/share/<token>`, one base64url
// segment; making one stays gated) and the app icons. Anything at `/api/share/<one segment>` would be public, so
// tests/proxy.test.ts fails if any file other than app/api/share/route.ts and app/api/share/[token]/route.ts is
// under app/api/share/ (route groups included), or if public/api/ exists; it also checks this matcher with
// Next.js's own matching.
export const config = {
  matcher: ["/((?!api/auth/|api/health$|api/share/[A-Za-z0-9_-]+$|signin$|_next/static|_next/image|icon\\.svg$|apple-icon\\.png$|icon-(?:192|512)\\.png$|manifest\\.webmanifest$).*)"],
};
