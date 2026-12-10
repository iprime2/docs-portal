import { expect, test } from "@playwright/test";
import { signInAs } from "../session";

// Against e2e/fake-github.mts (repository e2e/no-commits): the commit list answers 500.

test("home still shows the folders, without Recently changed", async ({ context, page }) => {
  await signInAs(context, "1001");
  const res = await page.goto("/browse");
  expect(res?.status()).toBe(200);
  await expect(page.getByRole("region", { name: "Folders" }).getByRole("link")).toHaveText([/papers/, /recipes/]);
  await expect(page.getByRole("region", { name: "Recently changed" })).toHaveCount(0);
  await expect(page.getByText("Could not reach GitHub")).toHaveCount(0);
});
