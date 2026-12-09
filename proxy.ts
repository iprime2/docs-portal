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

export const config = {
  matcher: ["/((?!api/auth/|api/health$|signin$|_next/static|_next/image|icon\\.svg$|apple-icon\\.png$|icon-(?:192|512)\\.png$|manifest\\.webmanifest$).*)"],
};
