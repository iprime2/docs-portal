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

test("home warns that the token expires in 5 days, links to how to make a new one, and never shows it", async ({ context, page }) => {
  await signInAs(context, "1001");
  await page.goto("/browse");
  const note = page.getByRole("status").filter({ hasText: "GitHub token" });
  await expect(note).toContainText(/^Your GitHub token expires in 5 days \(\d{1,2} [A-Z][a-z]{2} \d{4}\)\. Make a new one/);
  await expect(note.getByRole("link", { name: "How to make one" })).toHaveAttribute("href", /#6-create-a-read-only-token-for-your-documents$/);
  await expect(page.getByRole("region", { name: "Folders" })).toBeVisible();
  await expect(page.getByText("fake-github-token")).toHaveCount(0);

  await page.goto("/settings");
  const token = page.locator("dl > div", { has: page.locator("dt").getByText("GitHub token", { exact: true }) }).locator("dd");
  await expect(token).toContainText("Expires in 5 days");
  await expect(token.getByRole("link", { name: "Make a new one" })).toHaveAttribute("href", /#6-create-a-read-only-token-for-your-documents$/);
});
