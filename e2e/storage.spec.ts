import { expect, test } from "@playwright/test";
import { signInAs } from "./session";

// e2e has no GitHub access, so the owner sees the failure notice; the report itself is covered by
// tests/storage-page.test.ts with a stubbed GitHub.

test("storage: a visitor is sent to sign in", async ({ page, request }) => {
  await page.goto("/storage");
  await expect(page).toHaveURL(/\/signin\?callbackUrl=%2Fstorage$/);
  const res = await request.get("/storage", { maxRedirects: 0 });
  expect(res.status()).toBe(307);
  expect(await res.text()).not.toContain("Space by type");
});

test("storage: another GitHub account is refused", async ({ context, page }) => {
  await signInAs(context, "2002");
  await page.goto("/storage");
  await expect(page).toHaveURL(/\/signin\?/);
});

test("storage: the owner gets the page, never cached, and a notice when GitHub fails", async ({ context, page }) => {
  await signInAs(context, "1001");
  const res = await page.goto("/storage");
  expect(res?.status()).toBe(200);
  const cache = res?.headers()["cache-control"] ?? "";
  expect(cache).toContain("private");
  expect(cache).toContain("no-store");
  expect(res?.headers()["x-robots-tag"]).toBe("noindex, nofollow");
  await expect(page.getByRole("heading", { name: "Storage" })).toBeVisible();
  await expect(page.getByRole("alert").filter({ hasText: "Could not reach GitHub" })).toBeVisible();
  await expect(page.getByText(/\d+ files?\b/)).toHaveCount(0);
  await page.getByRole("link", { name: "Back to all files" }).click();
  await expect(page).toHaveURL(/\/browse$/);
});
