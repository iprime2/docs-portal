import { expect, test, type Page } from "@playwright/test";
import { signInAs } from "./session";

// The browser's request to the download route is answered here with made-up files: no GitHub access.
async function serveFile(page: Page, body: Buffer | string, status = 200) {
  await page.route("**/api/download?*", (route) => route.fulfill({ status, body }));
}

const PNG_1PX = Buffer.from(
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==",
  "base64",
);
const PDF_MIN = "%PDF-1.1\n1 0 obj<</Type/Catalog/Pages 2 0 R>>endobj\n2 0 obj<</Type/Pages/Kids[]/Count 0>>endobj\ntrailer<</Root 1 0 R>>\n%%EOF\n";

test.beforeEach(async ({ context }) => {
  await signInAs(context, "1001");
});

test("shows an image", async ({ page }) => {
  await serveFile(page, PNG_1PX);
  await page.goto("/preview?path=papers%2Fscan.png");
  await expect(page.getByRole("heading", { name: "scan.png" })).toBeVisible();
  await expect(page.locator("img")).toHaveAttribute("src", /^blob:/);
  expect(await page.locator("img").evaluate((img: HTMLImageElement) => img.naturalWidth)).toBe(1);
});

test("zooms an image with the buttons and a double-click", async ({ page }) => {
  await serveFile(page, PNG_1PX);
  await page.goto("/preview?path=papers%2Fscan.png");
  const zoom = page.getByRole("group", { name: "Zoom" });
  await expect(zoom.getByRole("button", { name: "Fit to screen" })).toHaveText("100%");
  await zoom.getByRole("button", { name: "Zoom in" }).click();
  await expect(zoom.getByRole("button", { name: "Fit to screen" })).toHaveText("150%");
  await zoom.getByRole("button", { name: "Fit to screen" }).click();
  await expect(zoom.getByRole("button", { name: "Fit to screen" })).toHaveText("100%");
  await page.locator("img").dblclick();
  await expect(zoom.getByRole("button", { name: "Fit to screen" })).toHaveText("250%");
  await expect(page.locator("[data-zoomed]")).toHaveCount(1);
  await page.locator("img").dblclick();
  await expect(zoom.getByRole("button", { name: "Fit to screen" })).toHaveText("100%");
  await expect(page.locator("[data-zoomed]")).toHaveCount(0);
});

test("shows a PDF in a frame", async ({ page }) => {
  await serveFile(page, PDF_MIN);
  await page.goto("/preview?path=papers%2Fform.pdf");
  await expect(page.locator("iframe[title='PDF preview']")).toHaveAttribute("src", /^blob:/);
  await expect(page.getByRole("link", { name: "Open full screen" })).toBeVisible();
  // pdf.js finds no pages here, so there is no strip of thumbnails
  await expect(page.getByRole("navigation", { name: "Pages" })).toHaveCount(0);
});

test("shows page thumbnails and jumps to a page", async ({ page, browser }) => {
  // A made-up two-page PDF, printed by the browser itself.
  const maker = await browser.newPage();
  await maker.setContent(`<h1>Page one</h1><p style="page-break-after:always">Made-up text.</p><h1>Page two</h1>`);
  const pdf = await maker.pdf({ format: "A4" });
  await maker.close();

  await serveFile(page, pdf);
  await page.goto("/preview?path=papers%2Fform.pdf");
  const frame = page.locator("iframe[title='PDF preview']");
  const first = page.getByRole("button", { name: "Page 1", exact: true });
  await expect(first).toHaveAttribute("aria-current", "page");
  await page.getByRole("button", { name: "Page 2", exact: true }).click();
  await expect(frame).toHaveAttribute("src", /^blob:.*#page=2$/);
  await expect(page.getByRole("button", { name: "Page 2", exact: true })).toHaveAttribute("aria-current", "page");
  await expect(first).not.toHaveAttribute("aria-current");
});

test("shows text as text, never as markup", async ({ page }) => {
  await serveFile(page, "<script>window.pwned = 1</script>plain notes");
  await page.goto("/preview?path=papers%2Fnotes.txt");
  await expect(page.getByText("plain notes")).toBeVisible();
  expect(await page.evaluate(() => (window as unknown as { pwned?: number }).pwned)).toBeUndefined();
});

test("still previews when the file list cannot be loaded", async ({ page }) => {
  // No GitHub here, so the side list of files is left out and the preview carries on alone.
  await page.setViewportSize({ width: 1440, height: 900 });
  await serveFile(page, "plain notes");
  await page.goto("/preview?path=papers%2Fnotes.txt");
  await expect(page.getByText("plain notes")).toBeVisible();
  await expect(page.getByRole("navigation", { name: "Files" })).toHaveCount(0);
  await page.setViewportSize({ width: 390, height: 844 });
  await expect(page.getByRole("button", { name: "Files" })).toHaveCount(0);
});

test("remembers opened files on this device, newest first, and forgets a missing one", async ({ page }) => {
  const recent = () => page.evaluate(() => JSON.parse(localStorage.getItem("recent-files") ?? "[]"));
  await serveFile(page, "plain notes");
  await page.goto("/preview?path=papers%2Fnotes.txt");
  await expect(page.getByText("plain notes")).toBeVisible();
  await page.goto("/preview?path=papers%2Fother.txt");
  await expect(page.getByText("plain notes")).toBeVisible();
  expect(await recent()).toEqual(["papers/other.txt", "papers/notes.txt"]);

  await page.unroute("**/api/download?*");
  await serveFile(page, "Not found", 404);
  await page.goto("/preview?path=papers%2Fnotes.txt");
  await expect(page.getByText("no longer in the repository")).toBeVisible();
  expect(await recent()).toEqual(["papers/other.txt"]);
});

test("signing out clears the recent files, pinned folders and pinned files", async ({ page }) => {
  await page.goto("/tools");
  await page.evaluate(() => {
    localStorage.setItem("recent-files", JSON.stringify(["papers/notes.txt"]));
    localStorage.setItem("pinned-folders", JSON.stringify(["papers"]));
    localStorage.setItem("pinned-files", JSON.stringify(["papers/notes.txt"]));
  });
  await page.getByRole("button", { name: "Account" }).click();
  await page.getByRole("group", { name: "Account" }).getByRole("button", { name: "Sign out" }).click();
  await page.waitForURL(/\/signin/);
  for (const key of ["recent-files", "pinned-folders", "pinned-files"]) {
    expect(await page.evaluate((k) => localStorage.getItem(k), key)).toBeNull();
  }
});

test("pins a file from its preview, shows it on home, and unpins it there", async ({ page }) => {
  const pinnedFiles = () => page.evaluate(() => JSON.parse(localStorage.getItem("pinned-files") ?? "[]"));
  await serveFile(page, "plain notes");
  await page.goto("/preview?path=papers%2Fnotes.txt");
  await expect(page.getByText("plain notes")).toBeVisible();
  const pin = page.getByRole("button", { name: "Pin to home" });
  await expect(pin).toHaveAttribute("aria-pressed", "false");
  expect((await pin.boundingBox())!.height).toBeGreaterThanOrEqual(44);
  await pin.click();
  await expect(pin).toHaveAttribute("aria-pressed", "true");
  expect(await pinnedFiles()).toEqual(["papers/notes.txt"]);

  // No GitHub here, so home shows its error; this device's pins still show under it.
  await page.goto("/browse");
  const pinned = page.getByRole("region", { name: "Pinned" });
  const link = pinned.getByRole("link", { name: /notes\.txt/ });
  await expect(link).toHaveAttribute("href", "/preview?path=papers%2Fnotes.txt");
  await expect(pinned).toContainText("papers");

  await link.click();
  await expect(page.getByRole("button", { name: "Pin to home" })).toHaveAttribute("aria-pressed", "true");
  await page.goto("/browse");
  await page.getByRole("button", { name: "Unpin notes.txt" }).click();
  await expect(page.getByRole("region", { name: "Pinned" })).toHaveCount(0);
  expect(await pinnedFiles()).toEqual([]);
});

test("unpins from the preview, and lists pinned folders before pinned files", async ({ page }) => {
  await serveFile(page, "plain notes");
  await page.goto("/preview?path=papers%2Fnotes.txt");
  await page.evaluate(() => localStorage.setItem("pinned-folders", JSON.stringify(["papers"])));
  const pin = page.getByRole("button", { name: "Pin to home" });
  await pin.click();
  await pin.click();
  await expect(pin).toHaveAttribute("aria-pressed", "false");
  await pin.click();

  await page.goto("/browse");
  const items = page.getByRole("region", { name: "Pinned" }).getByRole("listitem");
  await expect(items).toHaveCount(2);
  await expect(items.nth(0).getByRole("link")).toHaveAttribute("href", "/browse?dir=papers");
  await expect(items.nth(1).getByRole("link")).toHaveAttribute("href", "/preview?path=papers%2Fnotes.txt");
});

test("unpins a file that is no longer in the repository", async ({ page }) => {
  await page.goto("/tools");
  await page.evaluate(() => localStorage.setItem("pinned-files", JSON.stringify(["papers/kept.txt", "papers/gone.txt"])));
  await serveFile(page, "Not found", 404);
  await page.goto("/preview?path=papers%2Fgone.txt");
  await expect(page.getByText("no longer in the repository")).toBeVisible();
  expect(await page.evaluate(() => JSON.parse(localStorage.getItem("pinned-files") ?? "[]"))).toEqual(["papers/kept.txt"]);
  await page.goto("/browse");
  await expect(page.getByRole("button", { name: /^Unpin / })).toHaveCount(1);
  await expect(page.getByRole("button", { name: "Unpin kept.txt" })).toBeVisible();
});

test("shows nothing pinned on home, and survives bad stored data", async ({ page }) => {
  await page.goto("/tools");
  await page.evaluate(() => localStorage.setItem("pinned-files", "{not json"));
  await page.goto("/browse");
  await expect(page.getByText("Could not reach GitHub")).toBeVisible();
  await expect(page.getByRole("region", { name: "Pinned" })).toHaveCount(0);
});

test("copies the app's own link to the file", async ({ page, context, baseURL }) => {
  await context.grantPermissions(["clipboard-read", "clipboard-write"]);
  await serveFile(page, "made-up text");
  await page.goto("/preview?path=papers%2Fnotes.txt");
  await page.getByRole("button", { name: "Copy link to this file" }).click();
  await expect(page.getByRole("status").filter({ hasText: "Link copied" })).toBeAttached();
  expect(await page.evaluate(() => navigator.clipboard.readText())).toBe(`${baseURL}/preview?path=papers%2Fnotes.txt`);
});

test("explains a missing file", async ({ page }) => {
  await serveFile(page, "Not found", 404);
  await page.goto("/preview?path=papers%2Fgone.pdf");
  await expect(page.getByText("no longer in the repository")).toBeVisible();
});

test("offers download only for other types", async ({ page }) => {
  await page.goto("/preview?path=papers%2Fsheet.xls");
  await expect(page.getByText("has no preview")).toBeVisible();
  await expect(page.getByRole("link", { name: "Download" })).toHaveAttribute(
    "href",
    "/api/download?path=papers%2Fsheet.xls",
  );
});

test("rejects a malformed path", async ({ page }) => {
  // The page streams, so the status is already 200 when the path is checked: the preview's not-found shows instead.
  await page.goto("/preview?path=..%2Fx.pdf");
  await expect(page.getByText("This file is not in the library.")).toBeVisible();
  await expect(page.locator("iframe, img")).toHaveCount(0);
});

test("fits a phone screen", async ({ browser }) => {
  const context = await browser.newContext({ viewport: { width: 375, height: 667 } });
  await signInAs(context, "1001");
  const page = await context.newPage();
  await serveFile(page, PNG_1PX);
  await page.goto("/preview?path=papers%2Fa%20very%20long%20file%20name%20that%20goes%20on%20and%20on.png");
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
  expect(overflow).toBeLessThanOrEqual(0);
  await context.close();
});

test("a visitor cannot open a preview", async ({ browser }) => {
  const context = await browser.newContext();
  const page = await context.newPage();
  await page.goto("/preview?path=papers%2Fscan.png");
  await expect(page).toHaveURL(/\/signin\?/);
  await context.close();
});

test("downloads through the page, keeping GitHub's link out of the address bar", async ({ page }) => {
  await serveFile(page, "plain notes");
  await page.goto("/preview?path=papers%2Fnotes.txt");
  const [download] = await Promise.all([page.waitForEvent("download"), page.getByRole("link", { name: "Download" }).click()]);
  expect(download.suggestedFilename()).toBe("notes.txt");
  expect(page.url()).toContain("/preview?path=papers%2Fnotes.txt");
});

test("sends a strict content security policy", async ({ page }) => {
  const res = await page.goto("/preview?path=papers%2Fnotes.txt");
  const csp = res?.headers()["content-security-policy"] ?? "";
  expect(csp).toContain("default-src 'self'");
  expect(csp).toContain("connect-src 'self' https://raw.githubusercontent.com;");
  expect(csp).not.toContain("unsafe-eval");
});

test("pins a file from the More menu on a phone", async ({ browser }) => {
  const context = await browser.newContext({ viewport: { width: 390, height: 844 } });
  await signInAs(context, "1001");
  const page = await context.newPage();
  await serveFile(page, "plain notes");
  await page.goto("/preview?path=papers%2Fnotes.txt");
  const pin = page.getByRole("button", { name: "Pin to home" });
  await expect(pin).toBeHidden();
  await page.getByRole("button", { name: "More actions" }).click();
  await pin.click();
  await expect(pin).toHaveAttribute("aria-pressed", "true");
  const box = (await pin.boundingBox())!;
  expect(box.height).toBeGreaterThanOrEqual(44);

  await page.goto("/browse");
  const unpin = page.getByRole("button", { name: "Unpin notes.txt" });
  const unpinBox = (await unpin.boundingBox())!;
  expect(Math.min(unpinBox.width, unpinBox.height)).toBeGreaterThanOrEqual(44);
  expect(await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)).toBeLessThanOrEqual(0);
  await context.close();
});
