import { expect, test } from "@playwright/test";
import { signInAs } from "./session";

// The account menu's picture and /settings on the app with no GitHub settings. This project keeps the CSP, so
// the picture test also shows that the policy lets GitHub's avatar host through. The avatar host is answered
// here with a made-up picture: no request leaves the machine.

const AVATAR = "https://avatars.githubusercontent.com/u/1001?v=4"; // a made-up user ID
const PNG_1PX = Buffer.from(
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==",
  "base64",
);

test("shows GitHub's avatar from the session, small, which the CSP allows", async ({ context, page }) => {
  await signInAs(context, "1001", { login: "made-up-owner", picture: AVATAR });
  const asked: string[] = [];
  await page.route("https://avatars.githubusercontent.com/**", (route) => {
    asked.push(route.request().url());
    return route.fulfill({ contentType: "image/png", body: PNG_1PX });
  });
  const refused: string[] = [];
  page.on("console", (msg) => {
    if (/Content Security Policy/i.test(msg.text())) refused.push(msg.text());
  });
  await page.goto("/settings");
  const picture = page.getByRole("button", { name: "Account", exact: true }).locator("img");
  await expect(picture).toHaveJSProperty("naturalWidth", 1);
  expect(asked).toEqual([`${AVATAR}&s=64`]);
  expect(refused).toEqual([]);
});

test("falls back to the login's first letter when the avatar fails to load", async ({ context, page }) => {
  await signInAs(context, "1001", { login: "made-up-owner", picture: AVATAR });
  await page.route("https://avatars.githubusercontent.com/**", (route) => route.abort());
  await page.goto("/settings");
  const button = page.getByRole("button", { name: "Account", exact: true });
  await expect(button.locator("img")).toHaveCount(0);
  await expect(button).toHaveText("M");
});

test("settings: the owner sees GitHub unreachable and share links off when they are not configured", async ({ context, page }) => {
  await signInAs(context, "1001", { login: "made-up-owner" });
  const res = await page.goto("/settings");
  expect(res?.headers()["x-robots-tag"]).toBe("noindex, nofollow");
  const status = (term: string) => page.locator("dl > div", { has: page.locator("dt", { hasText: term }) }).locator("dd");
  await expect(status("Documents")).toHaveText(/^GitHub repository\s*Cannot be reached right now$/);
  await expect(status("Share links")).toHaveText("Off");
});

test("settings: a visitor is sent to sign in", async ({ page, request }) => {
  await page.goto("/settings");
  await expect(page).toHaveURL(/\/signin\?callbackUrl=%2Fsettings$/);
  const res = await request.get("/settings", { maxRedirects: 0 });
  expect(res.status()).toBe(307);
  expect(await res.text()).not.toContain("Share links");
});

test("settings: another GitHub account is refused", async ({ context, page }) => {
  await signInAs(context, "2002", { login: "made-up-stranger" });
  await page.goto("/settings");
  await expect(page).toHaveURL(/\/signin\?/);
  await expect(page.getByText("made-up-stranger")).toHaveCount(0);
});
