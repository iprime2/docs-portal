import { expect, test } from "@playwright/test";
import { signInAs } from "./session";

test("the duplicates page needs sign-in", async ({ page }) => {
  await page.goto("/browse/duplicates");
  await expect(page).toHaveURL(/\/signin\?callbackUrl=%2Fbrowse%2Fduplicates$/);
});

test("the duplicates page refuses another GitHub account", async ({ context, page }) => {
  await signInAs(context, "2002");
  await page.goto("/browse/duplicates");
  await expect(page).toHaveURL(/\/signin\?/);
});

test("the owner sees an error, not an empty list, when GitHub is not configured, and the page is not cached", async ({ context, page }) => {
  await signInAs(context, "1001");
  const res = await page.goto("/browse/duplicates");
  expect(res?.status()).toBe(200);
  const cache = res?.headers()["cache-control"] ?? "";
  expect(cache).toContain("private");
  expect(cache).toContain("no-store");
  await expect(page.getByRole("heading", { name: "Duplicate files", level: 1 })).toBeVisible();
  await expect(page.getByText("Could not reach GitHub")).toBeVisible();
  await expect(page.getByText("No duplicate files")).toHaveCount(0);
  await page.getByRole("link", { name: "Back to files" }).click();
  await expect(page).toHaveURL(/\/browse$/);
});
