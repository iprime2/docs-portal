import { readFile } from "node:fs/promises";
import { expect, test } from "@playwright/test";
import { signInAs } from "../session";

// Against e2e/fake-github.mts (repository e2e/docs): made-up files only.

test.describe("signed in", () => {
  test.beforeEach(async ({ context }) => {
    await signInAs(context, "1001");
  });

  test("home lists the folders and the recently changed files, without denied ones", async ({ page }) => {
    await page.goto("/browse");
    const folders = page.getByRole("region", { name: "Folders" });
    await expect(folders.getByRole("link")).toHaveText([/papers/, /recipes/]);
    await expect(page.getByRole("region", { name: "Files" }).getByRole("link", { name: /^readme\.txt/ })).toBeVisible();
    const changed = page.getByRole("region", { name: "Recently changed" });
    // newest first; the denied file and the removed one are left out
    await expect(changed.getByRole("link")).toHaveText([/notes\.txt/, /soup\.md/, /readme\.txt/]);
    await expect(page.getByText("my-secret.txt")).toHaveCount(0);
    await expect(page.getByText(".env")).toHaveCount(0);
  });

  test("a folder lists its files and subfolders", async ({ page }) => {
    await page.goto("/browse?dir=papers");
    await expect(page.getByRole("heading", { name: "papers" })).toBeVisible();
    await expect(page.getByRole("region", { name: "Folders" }).getByRole("link")).toHaveText([/old/]);
    const files = page.getByRole("region", { name: "Files" });
    await expect(files.getByRole("link", { name: /^Download / })).toHaveCount(4); // a.pdf, broken.txt, notes.txt, scan.png
    await expect(files.getByText("my-secret.txt")).toHaveCount(0);
  });

  test("an unknown folder is not found", async ({ page }) => {
    // the page streams, so the status is already 200: the not-found page shows instead
    await page.goto("/browse?dir=nope");
    await expect(page.getByRole("heading", { name: "404" })).toBeVisible();
  });

  test("search finds by name and never shows a denied file", async ({ page }) => {
    await page.goto("/browse?q=soup");
    await expect(page.getByRole("region", { name: "1 match" }).getByRole("link", { name: /^soup\.md recipes/ })).toBeVisible();
    await page.goto("/browse?q=secret");
    await expect(page.getByText("No files match")).toBeVisible();
  });

  test("previews a file with bytes from the fake, then downloads it", async ({ page }) => {
    await page.goto("/preview?path=papers%2Fnotes.txt");
    await expect(page.locator("main pre")).toHaveText("Made-up notes served by the fake GitHub.\n");
    const [download] = await Promise.all([page.waitForEvent("download"), page.getByRole("link", { name: "Download", exact: true }).click()]);
    expect(download.suggestedFilename()).toBe("notes.txt");
    expect(await readFile(await download.path(), "utf8")).toBe("Made-up notes served by the fake GitHub.\n");
  });

  test("previews an image", async ({ page }) => {
    await page.goto("/preview?path=papers%2Fscan.png");
    await expect(page.locator("main img")).toHaveJSProperty("naturalWidth", 1);
  });

  test("a file GitHub fails to serve shows the error", async ({ page }) => {
    await page.goto("/preview?path=papers%2Fbroken.txt");
    await expect(page.getByText("Could not load the file. Try again.")).toBeVisible();
  });

  test("download redirects to the fake's link for a listed file", async ({ context }) => {
    const res = await context.request.get("/api/download?path=papers%2Fnotes.txt", { maxRedirects: 0 });
    expect(res.status()).toBe(302);
    expect(res.headers()["location"]).toMatch(/^http:\/\/127\.0\.0\.1:\d+\/raw\/e2e\/docs\/f{40}\/papers\/notes\.txt\?token=/);
    expect(res.headers()["cache-control"]).toBe("private, no-store");
  });

  for (const path of ["papers/my-secret.txt", ".env", "papers/missing.txt", "../papers/notes.txt", "papers/../readme.txt", "/readme.txt", "papers//notes.txt"]) {
    test(`download refuses ${JSON.stringify(path)}`, async ({ context }) => {
      const res = await context.request.get(`/api/download?path=${encodeURIComponent(path)}`, { maxRedirects: 0 });
      expect(res.status()).toBe(404);
      expect(res.headers()["location"]).toBeUndefined();
    });
  }

  test("the production CSP is unchanged: file bytes from GitHub only, never loopback", async ({ page }) => {
    const res = await page.goto("/browse");
    const csp = res?.headers()["content-security-policy"] ?? "";
    expect(csp).toContain("connect-src 'self' https://raw.githubusercontent.com;");
    expect(csp).not.toMatch(/127\.0\.0\.1|localhost/);
  });
});

test.describe("signed out", () => {
  test("pages send you to sign in", async ({ page }) => {
    await page.goto("/browse?dir=papers");
    await expect(page).toHaveURL(/\/signin\?callbackUrl=%2Fbrowse%3Fdir%3Dpapers$/);
    await expect(page.getByText("notes.txt")).toHaveCount(0);
  });

  test("download is refused", async ({ request }) => {
    const res = await request.get("/api/download?path=papers%2Fnotes.txt", { maxRedirects: 0 });
    expect(res.status()).toBe(401);
  });

  test("another GitHub account is refused", async ({ context, page }) => {
    await signInAs(context, "2002");
    await page.goto("/browse");
    await expect(page).toHaveURL(/\/signin/);
    const res = await context.request.get("/api/download?path=papers%2Fnotes.txt", { maxRedirects: 0 });
    expect(res.status()).toBe(401);
  });
});

test("health answers 200 when the repository can be listed", async ({ request }) => {
  const res = await request.get("/api/health");
  expect(res.status()).toBe(200);
  expect(await res.text()).toBe("ok");
});
