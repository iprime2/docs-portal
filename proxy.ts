import { getToken } from "next-auth/jwt";
import { NextResponse, type NextRequest } from "next/server";
import { isOwner } from "@/lib/owner";

/** First gate: anyone but the owner is sent to sign in (pages) or refused (API). Pages and route handlers check again. */
export async function proxy(req: NextRequest) {
  const token = await getToken({ req });
  if (isOwner(token?.githubId)) return NextResponse.next();
  if (req.nextUrl.pathname.startsWith("/api/")) {
    return new NextResponse("Unauthorized", { status: 401, headers: { "Cache-Control": "no-store" } });
  }
  const signIn = new URL("/signin", req.url);
  signIn.searchParams.set("callbackUrl", req.nextUrl.pathname + req.nextUrl.search);
  return NextResponse.redirect(signIn);
}

export const config = {
  matcher: ["/((?!api/auth/|api/health$|signin$|_next/static|_next/image|icon\\.svg$|apple-icon\\.png$).*)"],
};
