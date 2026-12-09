import { expect, test } from "@playwright/test";
import { signInAs } from "../session";

// Against e2e/fake-github.mts (repository e2e/no-tree): the tree answers 500.

test.describe("signed in", () => {
  test.beforeEach(async ({ context }) => {
    await signInAs(context, "1001");
  });

  test("home shows the error state", async ({ page }) => {
    await page.goto("/browse");
    await expect(page.locator("main").getByRole("alert")).toContainText("Could not reach GitHub");
    await expect(page.getByRole("region", { name: "Folders" })).toHaveCount(0);
  });

  test("download answers 502 without a link", async ({ context }) => {
    const res = await context.request.get("/api/download?path=papers%2Fnotes.txt", { maxRedirects: 0 });
    expect(res.status()).toBe(502);
    expect(res.headers()["location"]).toBeUndefined();
    expect(res.headers()["cache-control"]).toBe("private, no-store");
  });
});

test("health answers 503", async ({ request }) => {
  const res = await request.get("/api/health");
  expect(res.status()).toBe(503);
  expect(await res.text()).toBe("unavailable");
});
