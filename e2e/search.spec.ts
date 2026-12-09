import { expect, test } from "@playwright/test";
import { signInAs } from "./session";

// The search box's keyboard shortcut. The search form shows even when GitHub cannot be reached.

test.beforeEach(async ({ context }) => {
  await signInAs(context, "1001");
});

test('"/" focuses search and Esc leaves it', async ({ page }) => {
  await page.goto("/browse?q=notes");
  const box = page.getByRole("searchbox", { name: "Search all files" });
  await page.locator("body").click();
  // The shortcut works once the page's scripts have loaded; a "/" pressed before that does nothing.
  await expect(async () => {
    await page.keyboard.press("/");
    await expect(box).toBeFocused({ timeout: 500 });
  }).toPass();
  await expect(box).toHaveValue("notes"); // the "/" is not typed into it
  await page.keyboard.press("Escape");
  await expect(box).not.toBeFocused();
});

test('"/" with Ctrl held does nothing', async ({ page }) => {
  await page.goto("/browse?q=notes");
  await page.locator("body").click();
  await page.keyboard.press("Control+/");
  await expect(page.getByRole("searchbox", { name: "Search all files" })).not.toBeFocused();
});
