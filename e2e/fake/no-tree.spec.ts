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

  test("settings says GitHub could not be reached, and still shows the sign-in and version", async ({ page }) => {
    await page.goto("/settings");
    const library = page.getByRole("region", { name: "Library" });
    await expect(library).toContainText("Could not reach GitHub");
    await expect(library.getByRole("link", { name: "make a new one" })).toHaveAttribute("href", /#6-create-a-read-only-token-for-your-documents$/);
    await expect(library.locator("dt").getByText("GitHub token", { exact: true })).toHaveCount(0);
    await expect(page.getByRole("region", { name: "Sign-in" })).toContainText("Each visit renews it for 7 days");
    await expect(page.getByRole("region", { name: "App" })).toContainText("Version");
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
