import { NextResponse } from "next/server";
import { auth } from "@/lib/auth";
import { isOwner } from "@/lib/owner";

/** First gate: anyone but the owner is sent to sign in (pages) or refused (API). Pages and route handlers check again. */
export const proxy = auth((req) => {
  if (isOwner(req.auth?.githubId)) return NextResponse.next();
  if (req.nextUrl.pathname.startsWith("/api/")) {
    return new NextResponse("Unauthorized", { status: 401, headers: { "Cache-Control": "no-store" } });
  }
  const signIn = new URL("/signin", req.url);
  signIn.searchParams.set("callbackUrl", req.nextUrl.pathname + req.nextUrl.search);
  return NextResponse.redirect(signIn);
});

// Public: the sign-in routes and page, the health check, a share link (`/api/share/<token>`, one base64url
// segment; making one stays gated) and the app icons. Anything at `/api/share/<one segment>` would be public, so
// tests/proxy.test.ts fails if any file other than app/api/share/route.ts and app/api/share/[token]/route.ts is
// under app/api/share/ (route groups included), or if public/api/ exists; it also checks this matcher with
// Next.js's own matching.
export const config = {
  matcher: ["/((?!api/auth/|api/health$|api/share/[A-Za-z0-9_-]+$|signin$|_next/static|_next/image|icon\\.svg$|apple-icon\\.png$|icon-(?:192|512)\\.png$|manifest\\.webmanifest$).*)"],
};
