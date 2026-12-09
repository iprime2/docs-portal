import { expect, test } from "@playwright/test";
import { signInAs } from "./session";

// What the owner sees when something goes wrong. Made-up files only.

test.describe("signed in", () => {
  test.beforeEach(async ({ context }) => {
    await signInAs(context, "1001");
  });

  test("preview: the session ended", async ({ page }) => {
    await page.route("**/api/download?*", (route) => route.fulfill({ status: 401, body: "Unauthorized" }));
    await page.goto("/preview?path=papers%2Fa.pdf");
    await expect(page.getByText("Your session ended")).toBeVisible();
  });

  test("preview: the network fails", async ({ page }) => {
    await page.route("**/api/download?*", (route) => route.abort("internetdisconnected"));
    await page.goto("/preview?path=papers%2Fa.png");
    await expect(page.getByText("Could not load the file. Try again.")).toBeVisible();
  });

  test("preview: GitHub fails", async ({ page }) => {
    await page.route("**/api/download?*", (route) => route.fulfill({ status: 502, body: "Could not reach GitHub" }));
    await page.goto("/preview?path=papers%2Fnotes.txt");
    await expect(page.getByText("Could not load the file. Try again.")).toBeVisible();
  });

  test("browse: an unknown sort value still shows the folder page", async ({ page }) => {
    const res = await page.goto("/browse?dir=papers&sort=%3Cnope%3E");
    expect(res?.status()).toBe(200);
    await expect(page.getByRole("heading", { name: "papers" })).toBeVisible();
    await expect(page.getByText("Could not reach GitHub")).toBeVisible(); // e2e has no GitHub
  });

  test("tools: the session ended", async ({ page }) => {
    await page.route("**/api/download?*", (route) => route.fulfill({ status: 401, body: "Unauthorized" }));
    await page.goto("/tools?path=papers%2Fa.pdf");
    await expect(page.getByText("Your session ended")).toBeVisible();
    await expect(page.getByRole("button", { name: "Compress PDF" })).toHaveCount(0);
  });

  test("tools: a damaged PDF", async ({ page }) => {
    await page.route("**/api/download?*", (route) => route.fulfill({ status: 200, body: "%PDF-1.4 not really a pdf" }));
    await page.goto("/tools?path=papers%2Fbroken.pdf");
    await page.getByRole("button", { name: "Compress PDF" }).click();
    await expect(page.getByText("could not be opened")).toBeVisible();
    await expect(page.getByRole("button", { name: "Compress PDF" })).toBeEnabled();
  });

  test("tools: an image the browser cannot read", async ({ page }) => {
    await page.route("**/api/download?*", (route) => route.fulfill({ status: 200, body: "not an image" }));
    await page.goto("/tools?path=papers%2Fbroken.jpg");
    await page.getByRole("button", { name: "Convert image" }).click();
    await expect(page.getByText("cannot open this image")).toBeVisible();
  });
});

test("health: answers without sign-in and says nothing else", async ({ request }) => {
  // e2e runs without GitHub settings, so the repository cannot be listed
  const res = await request.get("/api/health");
  expect(res.status()).toBe(503);
  expect(await res.text()).toBe("unavailable");
  expect(res.headers()["cache-control"]).toBe("no-store");
});

test("health: the exemption covers that one path only", async ({ request }) => {
  const res = await request.get("/api/healthz", { maxRedirects: 0 });
  expect(res.status()).toBe(401);
});
