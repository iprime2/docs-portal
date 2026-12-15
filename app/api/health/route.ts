import { connection } from "next/server";
import { getSource, isSourceError } from "@/lib/source";

const headers = { "Cache-Control": "no-store", "Content-Type": "text/plain; charset=utf-8" };

/**
 * For an uptime monitor: 200 when the documents repository can be listed, else 503. Public, and says
 * nothing else: no names, counts or error details. Uses the one-minute snapshot cache, so pings cost at
 * most two GitHub calls a minute. An expired GITHUB_TOKEN shows up here first.
 */
export async function GET() {
  await connection(); // answer per request: never prerender a result at build time
  try {
    await getSource().snapshot();
    return new Response("ok", { status: 200, headers });
  } catch (err) {
    console.error("health check failed", isSourceError(err) ? err.status : "unexpected error");
    return new Response("unavailable", { status: 503, headers });
  }
}
