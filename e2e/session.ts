import type { BrowserContext } from "@playwright/test";
import { encode } from "next-auth/jwt";

export const SECRET = "e2e-only-secret"; // must match playwright.config.ts

/** Puts a session cookie for `githubId` in the browser, as if that account had signed in. */
export async function signInAs(context: BrowserContext, githubId: string) {
  const value = await encode({ token: { sub: githubId, githubId }, secret: SECRET });
  await context.addCookies([{ name: "next-auth.session-token", value, url: "http://localhost:3100" }]);
}
