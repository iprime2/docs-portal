import { expect, test } from "@playwright/test";
import { SESSION_COOKIE, signInAs } from "./session";

test("a visitor is sent to sign in", async ({ page }) => {
  await page.goto("/");
  await expect(page).toHaveURL(/\/signin\?callbackUrl=%2Fbrowse/);
  await expect(page.getByRole("button", { name: /sign in with github/i })).toBeVisible();
});

test("a visitor cannot download", async ({ request }) => {
  const res = await request.get("/api/download?path=papers/a.pdf", { maxRedirects: 0 });
  expect(res.status()).toBe(401);
});

test("a forged session cookie is refused", async ({ context, page }) => {
  await context.addCookies([{ name: SESSION_COOKIE, value: "forged", url: "http://localhost:3100" }]);
  await page.goto("/browse");
  await expect(page).toHaveURL(/\/signin\?/);
});

test("another GitHub account is refused", async ({ context, page }) => {
  await signInAs(context, "2002");
  await page.goto("/browse");
  await expect(page).toHaveURL(/\/signin\?/);
  const res = await context.request.get("/api/download?path=papers/a.pdf", { maxRedirects: 0 });
  expect(res.status()).toBe(401);
});

test("the owner gets in, and sees an error when GitHub is not configured", async ({ context, page }) => {
  await signInAs(context, "1001");
  const res = await page.goto("/browse");
  expect(res?.headers()["x-robots-tag"]).toBe("noindex, nofollow");
  expect(res?.headers()["x-frame-options"]).toBe("DENY");
  await expect(page.getByText("Could not reach GitHub")).toBeVisible();
  // no counts or folders that would look like the documents were deleted
  await expect(page.getByRole("heading", { name: "Your documents" })).toHaveCount(0);
  await expect(page.getByText(/\d+ files?\b/)).toHaveCount(0);
  const dl = await context.request.get("/api/download?path=papers/a.pdf", { maxRedirects: 0 });
  expect(dl.status()).toBe(502);
});

test("share links are off without SHARE_SECRET: none opens, and the owner can make none", async ({ context, page, baseURL }) => {
  for (const method of ["get", "post"] as const) {
    const opened = await context.request[method]("/api/share/AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA", { maxRedirects: 0 });
    expect(opened.status(), method).toBe(404);
  }
  await signInAs(context, "1001");
  const made = await context.request.post("/api/share", { data: { path: "papers/a.pdf", hours: 1 }, headers: { origin: baseURL! } });
  expect(made.status()).toBe(404);
  await page.goto("/preview?path=papers%2Fnotes.txt");
  await expect(page.getByRole("button", { name: "Copy link to this file" })).toBeVisible();
  await expect(page.getByRole("button", { name: "Share a link" })).toHaveCount(0);
});

test("the sign-in exemption covers the auth routes only", async ({ request }) => {
  const res = await request.get("/api/authors", { maxRedirects: 0 });
  expect(res.status()).toBe(401);
});

test("the sign-in page says when another account was refused", async ({ page }) => {
  await page.goto("/signin?error=AccessDenied");
  await expect(page.getByText("That GitHub account is not allowed here.")).toBeVisible();
  await expect(page.getByRole("button", { name: /sign in with github/i })).toBeVisible();
});

test("the sign-in page and the app icons load without a session", async ({ request }) => {
  for (const path of ["/signin", "/icon.svg", "/apple-icon.png"]) {
    const res = await request.get(path, { maxRedirects: 0 });
    expect(res.status(), path).toBe(200);
  }
});

test("the public sign-in page names nothing private and calls no other site", async ({ page, baseURL }) => {
  const origins = new Set<string>();
  page.on("request", (req) => origins.add(new URL(req.url()).origin));
  await page.setViewportSize({ width: 1280, height: 800 }); // the wide layout shows the most text
  const res = await page.goto("/signin");
  // signed-in pages may show GitHub's avatar; this page's policy does not let it, or anything else, load
  expect(res?.headers()["content-security-policy"]).toContain("img-src 'self' blob: data:;");
  expect(res?.headers()["content-security-policy"]).not.toContain("avatars.githubusercontent.com");
  await expect(page.getByRole("button", { name: /sign in with github/i })).toBeVisible();
  await page.waitForLoadState("networkidle");
  expect([...origins]).toEqual([new URL(baseURL!).origin]);
  // the e2e fixture names and the repository's name, anywhere in the HTML (hidden text and inline data included)
  const html = (await page.content()).toLowerCase();
  for (const name of ["papers/", "a.pdf", "scan.png"]) expect(html, name).not.toContain(name);
});

test("the app manifest and its icons load without a session, and name nothing private", async ({ request }) => {
  const res = await request.get("/manifest.webmanifest", { maxRedirects: 0 });
  expect(res.status()).toBe(200);
  const manifest = await res.json();
  expect(manifest).toMatchObject({ name: "Docs", short_name: "Docs", start_url: "/browse", display: "standalone" });
  const text = JSON.stringify(manifest).toLowerCase();
  for (const name of ["papers/", "a.pdf", "scan.png"]) expect(text, name).not.toContain(name);
  for (const icon of manifest.icons as { src: string }[]) {
    const img = await request.get(icon.src, { maxRedirects: 0 });
    expect(img.status(), icon.src).toBe(200);
  }
  const page = await request.get("/browse", { maxRedirects: 0 });
  expect(page.status()).toBe(307);
  expect(page.headers()["location"]).toContain("/signin?");
});
