import { expect, test } from "@playwright/test";
import { signInAs } from "../session";

// Against e2e/fake-github.mts (repository e2e/docs): made-up files only.
// A preview of a file that is not in the library offers no actions for it, and its bar does not echo the name.

test.beforeEach(async ({ context }) => {
  await signInAs(context, "1001");
});

const missing = [
  { why: "unknown", path: "papers/made-up-missing.txt", message: "This file is no longer in the repository." },
  { why: "denied", path: "papers/my-secret.txt", message: "This file is no longer in the repository." },
  { why: "malformed", path: "papers//notes.txt", message: "This file is not in the library." },
];

for (const { why, path, message } of missing) {
  test(`the bar offers no actions for a file that is ${why}`, async ({ page }) => {
    for (const width of [1280, 360]) {
      await page.setViewportSize({ width, height: 740 });
      await page.goto(`/preview?path=${encodeURIComponent(path)}`);
      await expect(page.getByText(message)).toBeVisible();

      const bar = page.getByRole("banner");
      await expect(bar.getByRole("heading", { name: "File not found", exact: true })).toBeVisible();
      await expect(bar.getByRole("link", { name: "Home", exact: true })).toBeVisible();
      await expect(bar.getByRole("link", { name: "Back to folder" })).toBeVisible();
      // nothing else in the bar, shown or folded away, but the account menu that ends every bar: no Download, More,
      // Pin, Share, Print, Copy link or Tools. The menu can appear a few milliseconds after Home and Back to folder,
      // so wait for it before reading the bar once.
      await expect(bar.getByRole("button", { name: "Account", exact: true })).toBeVisible();
      const controls = await bar.locator("a, button").evaluateAll((els) => els.map((el) => el.getAttribute("aria-label") ?? el.textContent?.trim()));
      expect(controls).toEqual(["Home", "Back to folder", "Account", "Settings", "Storage", "Sign out"]);
      await expect(page.getByRole("link", { name: "Download", exact: true })).toHaveCount(0);
      await expect(bar).not.toContainText(path.split("/").pop()!);
    }
  });
}

test("the bar of a listed file keeps its actions", async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 740 });
  await page.goto("/preview?path=papers%2Fnotes.txt");
  const bar = page.getByRole("banner");
  await expect(bar.getByRole("heading", { name: "notes.txt", exact: true })).toBeVisible();
  await expect(bar.getByRole("link", { name: "Download", exact: true })).toBeVisible();
  await expect(bar.getByRole("button", { name: "Pin to home" })).toBeVisible();
  await expect(bar.getByRole("button", { name: "Copy link to this file" })).toBeVisible();

  await page.setViewportSize({ width: 360, height: 740 });
  await expect(bar.getByRole("button", { name: "More actions" })).toBeVisible();
});
