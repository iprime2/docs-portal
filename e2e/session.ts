import type { BrowserContext } from "@playwright/test";
import { encode } from "next-auth/jwt";

export const SECRET = "e2e-only-secret"; // must match playwright.config.ts
// Auth.js's session cookie on plain http (https adds the __Secure- prefix); it is also the encryption salt.
export const SESSION_COOKIE = "authjs.session-token";

/**
 * Puts a session cookie for `githubId` in the browser, as if that account had signed in. `claims`: more of what
 * a real sign-in keeps, such as `login` and `picture` (GitHub's avatar); made-up values only.
 */
export async function signInAs(context: BrowserContext, githubId: string, claims: { login?: string; picture?: string } = {}) {
  const value = await encode({ token: { sub: githubId, githubId, ...claims }, secret: SECRET, salt: SESSION_COOKIE });
  await context.addCookies([{ name: SESSION_COOKIE, value, url: "http://localhost:3100" }]);
}
