import { readFile } from "node:fs/promises";
import { expect, test } from "@playwright/test";
import { signInAs } from "../session";

// Against e2e/fake-github.mts (repository e2e/docs), with a made-up SHARE_SECRET (playwright.config.ts): made-up
// files only. Share links open without a session; making one needs the owner, on this site.

const NOTES = "Made-up notes served by the fake GitHub.\n";

test("the owner makes a 1-hour link on a phone; a signed-out browser opens it, a changed link is refused", async ({ browser, context, page, baseURL }) => {
  await signInAs(context, "1001");
  await context.grantPermissions(["clipboard-read", "clipboard-write"]);
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/preview?path=papers%2Fnotes.txt");
  await expect(page.locator("main pre")).toHaveText(NOTES);

  await page.getByRole("button", { name: "More actions" }).click();
  await page.getByRole("button", { name: "Share a link" }).click();
  const dialog = page.getByRole("dialog", { name: "Share a link" });
  await expect(dialog).toContainText("shows your GitHub username, the documents repository's name and the file's path");
  const hour = dialog.getByRole("button", { name: "1 hour", exact: true });
  expect((await hour.boundingBox())!.height).toBeGreaterThanOrEqual(44);
  await hour.click();
  await expect(dialog.getByRole("status")).toContainText(/^Link copied — works until .+/);
  await expect(dialog).toContainText("Anyone with this link can open the file until then. You can't take back one link; changing SHARE_SECRET cancels all of them.");
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
  expect(overflow).toBeLessThanOrEqual(0);

  const link = await page.evaluate(() => navigator.clipboard.readText());
  expect(link).toMatch(new RegExp(`^${baseURL}/api/share/[A-Za-z0-9_-]+$`));
  expect(link).not.toMatch(/papers|notes/);
  await expect(dialog.getByRole("textbox", { name: "Share link" })).toHaveValue(link);

  // a fresh browser, never signed in
  const stranger = await browser.newContext();
  try {
    // following the link (a chat app's preview, a mail scanner, or the person) gets a page with one button and
    // nothing about the file; only the button's post goes on to GitHub's link
    const shown = await stranger.request.get(link, { maxRedirects: 0 });
    expect(shown.status()).toBe(200);
    expect(shown.headers()["content-type"]).toBe("text/html; charset=utf-8");
    expect(shown.headers()["cache-control"]).toBe("private, no-store");
    expect(shown.headers()["referrer-policy"]).toBe("no-referrer");
    expect(shown.headers()["x-robots-tag"]).toMatch(/noindex/);
    expect(shown.headers()["location"]).toBeUndefined();
    expect(await shown.text()).not.toMatch(/papers|notes|e2e|docs|raw|1001/i);
    const head = await stranger.request.head(link, { maxRedirects: 0 });
    expect(head.status()).toBe(200);
    expect(head.headers()["location"]).toBeUndefined();

    const redirect = await stranger.request.post(link, { maxRedirects: 0 });
    expect(redirect.status()).toBe(302);
    expect(redirect.headers()["cache-control"]).toBe("private, no-store");
    expect(redirect.headers()["referrer-policy"]).toBe("no-referrer");
    expect(redirect.headers()["x-robots-tag"]).toMatch(/noindex/);
    expect(new URL(redirect.headers()["location"]).pathname).toMatch(/^\/raw\//); // the fake's bytes, as GitHub's link

    // the person opens the link on a phone and taps the button; the file's bytes download (the fake sends octet-stream)
    const tab = await stranger.newPage();
    await tab.setViewportSize({ width: 390, height: 844 });
    await tab.goto(link);
    await expect(tab.getByText("A file was shared with you.")).toBeVisible();
    const open = tab.getByRole("button", { name: "Open the file", exact: true });
    expect((await open.boundingBox())!.height).toBeGreaterThanOrEqual(44);
    const [download] = await Promise.all([tab.waitForEvent("download"), open.click()]);
    expect(download.suggestedFilename()).toBe("notes.txt");
    expect(await readFile(await download.path(), "utf8")).toBe(NOTES);

    const token = link.slice(link.lastIndexOf("/") + 1);
    for (const changed of [`${token.slice(0, 5)}${token[5] === "A" ? "B" : "A"}${token.slice(6)}`, token.slice(0, -2), "made-up"]) {
      for (const method of ["get", "post"] as const) {
        const res = await stranger.request[method](`${baseURL}/api/share/${changed}`, { maxRedirects: 0 });
        expect(res.status(), `${method} ${changed}`).toBe(404);
        expect(await res.text()).toBe("Not found");
        expect(res.headers()["location"]).toBeUndefined();
      }
    }
  } finally {
    await stranger.close();
  }
});

test("on a wide screen the action sits in the bar, and each lifetime says when it ends", async ({ context, page }) => {
  await signInAs(context, "1001");
  await context.grantPermissions(["clipboard-read", "clipboard-write"]);
  await page.setViewportSize({ width: 1280, height: 800 });
  await page.goto("/preview?path=readme.txt");
  await page.getByRole("banner").getByRole("button", { name: "Share a link" }).click();
  const dialog = page.getByRole("dialog", { name: "Share a link" });
  const before = Date.now();
  const [made] = await Promise.all([page.waitForResponse("**/api/share"), dialog.getByRole("button", { name: "7 days", exact: true }).click()]);
  const { url, expires } = (await made.json()) as { url: string; expires: number };
  expect(expires - before).toBeGreaterThan(7 * 24 * 3_600_000 - 60_000);
  expect(expires - Date.now()).toBeLessThanOrEqual(7 * 24 * 3_600_000);
  // the date shown is the link's own expiry, in the device's time
  const expected = await page.evaluate((at) => new Date(at).toLocaleString(undefined, { dateStyle: "medium", timeStyle: "short" }), expires);
  await expect(dialog.getByRole("status")).toHaveText(`Link copied — works until ${expected}`);
  expect(await page.evaluate(() => navigator.clipboard.readText())).toBe(url);
  expect((await page.request.get(url, { maxRedirects: 0 })).status()).toBe(200);
  expect((await page.request.post(url, { maxRedirects: 0 })).status()).toBe(302);
  await dialog.getByRole("button", { name: "Close" }).click();
  await expect(dialog).toBeHidden();
});

test("says why no link was made, and never leaves the dialog waiting", async ({ context, page }) => {
  await signInAs(context, "1001");
  await page.setViewportSize({ width: 1280, height: 800 });
  await page.goto("/preview?path=readme.txt");
  await page.getByRole("banner").getByRole("button", { name: "Share a link" }).click();
  const dialog = page.getByRole("dialog", { name: "Share a link" });
  const status = dialog.getByRole("status");

  // something between the browser and the app answers with a page instead of the link
  await page.route("**/api/share", (route) => route.fulfill({ status: 200, contentType: "text/html", body: "<p>made-up proxy page</p>" }));
  await dialog.getByRole("button", { name: "24 hours", exact: true }).click();
  await expect(status).toHaveText("Could not make a link. Try again.");
  await expect(dialog.getByRole("button", { name: "24 hours", exact: true })).toBeEnabled();
  await page.unroute("**/api/share");

  // the session ended while the page was open: the first gate answers 401
  await context.clearCookies();
  await dialog.getByRole("button", { name: "1 hour", exact: true }).click();
  await expect(status).toHaveText("Your sign-in has ended. Reload the page to sign in again.");
});

test("only the owner, on this site, can make a link; the link path alone is public", async ({ browser, context, baseURL }) => {
  const body = { path: "papers/notes.txt", hours: 1 };
  // signed out: the first gate refuses making a link and every near miss of the public path
  for (const [method, path] of [["post", "/api/share"], ["get", "/api/share"], ["get", "/api/sharex/abc"], ["get", "/api/share/abc/def"]] as const) {
    const res = await context.request[method](path, { data: method === "post" ? body : undefined, maxRedirects: 0 });
    expect(res.status(), path).toBe(401);
  }
  // the public path reaches the route, which refuses a made-up token, followed or tapped
  expect((await context.request.get("/api/share/made-up", { maxRedirects: 0 })).status()).toBe(404);
  expect((await context.request.post("/api/share/made-up", { maxRedirects: 0 })).status()).toBe(404);

  // the owner, but sent from another site
  await signInAs(context, "1001");
  const crossSite = await context.request.post("/api/share", { data: body, headers: { origin: "https://evil.example" } });
  expect(crossSite.status()).toBe(403);
  const ok = await context.request.post("/api/share", { data: body, headers: { origin: baseURL! } });
  expect(ok.status()).toBe(200);

  const other = await browser.newContext();
  try {
    await signInAs(other, "2002");
    expect((await other.request.post(`${baseURL}/api/share`, { data: body, headers: { origin: baseURL! } })).status()).toBe(401);
  } finally {
    await other.close();
  }
});

test("the link's page works under its real CSP: nothing blocked, and its form may follow the redirect to GitHub's host only", async ({ browser, context, baseURL }) => {
  await signInAs(context, "1001");
  const made = await context.request.post("/api/share", { data: { path: "readme.txt", hours: 1 }, headers: { origin: baseURL! } });
  const { url } = (await made.json()) as { url: string };

  // this project bypasses the CSP (the fake serves bytes from loopback); this browser keeps it
  const strict = await browser.newContext({ bypassCSP: false });
  try {
    const tab = await strict.newPage();
    const blocked: string[] = [];
    tab.on("console", (m) => {
      if (/Content Security Policy/i.test(m.text())) blocked.push(m.text());
    });
    const posts: string[] = [];
    tab.on("request", (r) => {
      if (r.method() === "POST") posts.push("sent");
    });
    tab.on("requestfailed", (r) => {
      if (r.method() === "POST") posts.push(r.failure()?.errorText ?? "failed");
    });
    const res = await tab.goto(url);
    const csp = res!.headers()["content-security-policy"];
    expect(csp).toBe("default-src 'none'; style-src 'unsafe-inline'; form-action 'self' https://raw.githubusercontent.com; base-uri 'none'; frame-ancestors 'none'");
    const open = tab.getByRole("button", { name: "Open the file", exact: true });
    await expect(open).toBeVisible();
    expect(blocked).toEqual([]);

    // the post back to the link is allowed, so it is sent; the link answers with a redirect to the fake's loopback
    // host, which is not GitHub's, so the browser stops it: form-action governs that redirect, and GitHub's host
    // passes only because this page's policy names it
    await open.click();
    await expect.poll(() => blocked.join("\n")).toMatch(/form-action/);
    expect(posts).toEqual(["sent", "net::ERR_ABORTED"]);
    expect(tab.url()).toBe(url);
  } finally {
    await strict.close();
  }
});
