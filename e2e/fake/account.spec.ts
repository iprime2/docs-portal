import { expect, test, type Page } from "@playwright/test";
import { SESSION_COOKIE, signInAs } from "../session";

// The account menu at the end of every bar, and /settings, against e2e/fake-github.mts (repository e2e/docs):
// a made-up login, no picture (so the avatar is the login's first letter), made-up files only.

const LOGIN = "made-up-owner";
const LONG_NAME = "/preview?path=recipes%2Fa%20made-up%20file%20name%20long%20enough%20to%20need%20cutting%20short.txt";
const accountButton = (page: Page) => page.getByRole("banner").getByRole("button", { name: "Account", exact: true });
const accountMenu = (page: Page) => page.getByRole("group", { name: "Account", exact: true });
const status = (page: Page, term: string) => page.locator("dl > div", { has: page.locator("dt", { hasText: term }) }).locator("dd");

test.beforeEach(async ({ context }) => {
  await signInAs(context, "1001", { login: LOGIN });
});

test("the menu shows the login and opens Settings, which shows the app's status", async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 720 });
  await page.goto("/browse");
  await expect(accountMenu(page)).toBeHidden();
  await accountButton(page).click();
  const menu = accountMenu(page);
  await expect(menu).toContainText(`Signed in with GitHub as${LOGIN}`);
  await expect(menu.getByRole("link")).toHaveText(["Settings", "Storage"]);
  await expect(menu.getByRole("button", { name: "Sign out" })).toBeVisible();

  await menu.getByRole("link", { name: "Settings" }).click();
  await expect(page).toHaveURL(/\/settings$/);
  await expect(page.getByRole("heading", { name: "Settings", exact: true })).toBeVisible();
  await expect(accountMenu(page)).toBeHidden();
  await expect(status(page, "Signed in as")).toHaveText(LOGIN);
  await expect(status(page, "Documents")).toHaveText(/^GitHub repository\s*Reachable$/);
  await expect(status(page, "Share links")).toHaveText("On"); // the fake apps have a made-up SHARE_SECRET
  await expect(page.getByRole("link", { name: "Which ones there are" })).toHaveAttribute("href", /#7-add-the-settings-to-vercel$/);
  // the status is read-only (this device's own preferences are below it, e2e/fake/device-settings.spec.ts), and
  // no repository or file name (by role: the page navigated from stays in the DOM, hidden)
  const main = page.getByRole("main");
  await expect(main.locator("dl").locator("input, select, textarea")).toHaveCount(0);
  for (const name of ["e2e/docs", "papers", "notes.txt"]) await expect(main).not.toContainText(name);
});

test("the menu also opens Storage", async ({ page }) => {
  await page.goto("/settings");
  await accountButton(page).click();
  await accountMenu(page).getByRole("link", { name: "Storage" }).click();
  await expect(page).toHaveURL(/\/storage$/);
  await expect(page.getByRole("heading", { name: "Storage", exact: true })).toBeVisible();
});

test("by keyboard: Enter opens the menu, Tab enters it, Esc closes it and focus goes back to the avatar", async ({ page }) => {
  await page.goto("/browse");
  const button = accountButton(page);
  await button.focus();
  await page.keyboard.press("Enter");
  await expect(accountMenu(page)).toBeVisible();
  await page.keyboard.press("Tab");
  await expect(accountMenu(page).getByRole("link", { name: "Settings" })).toBeFocused();
  await page.keyboard.press("Escape");
  await expect(accountMenu(page)).toBeHidden();
  await expect(button).toBeFocused();
});

test("the avatar is the login's first letter when the session has no picture, and loads nothing", async ({ page }) => {
  const others: string[] = [];
  page.on("request", (req) => {
    if (!req.url().startsWith("http://localhost:")) others.push(req.url());
  });
  await page.goto("/browse");
  await expect(accountButton(page)).toHaveText("M");
  await expect(accountButton(page).locator("img")).toHaveCount(0);
  expect(others).toEqual([]);
});

test("Sign out in a preview's menu ends the session and clears Recent and Pinned", async ({ page }) => {
  await page.goto("/preview?path=papers%2Fnotes.txt");
  await expect(page.locator("main pre")).toBeVisible();
  await page.evaluate(() => {
    localStorage.setItem("recent-files", JSON.stringify(["papers/notes.txt"]));
    localStorage.setItem("pinned-folders", JSON.stringify(["papers"]));
    localStorage.setItem("pinned-files", JSON.stringify(["papers/notes.txt"]));
  });
  await accountButton(page).click();
  await accountMenu(page).getByRole("button", { name: "Sign out" }).click();
  await page.waitForURL(/\/signin/);
  for (const key of ["recent-files", "pinned-folders", "pinned-files"]) {
    expect(await page.evaluate((k) => localStorage.getItem(k), key), key).toBeNull();
  }
  await page.goto("/browse");
  await expect(page).toHaveURL(/\/signin\?callbackUrl=%2Fbrowse$/);
});

test("Sign out on the settings page ends the session too", async ({ page }) => {
  await page.goto("/settings");
  await page.getByRole("main").getByRole("button", { name: "Sign out" }).click();
  await page.waitForURL(/\/signin/);
  await page.goto("/settings");
  await expect(page).toHaveURL(/\/signin\?callbackUrl=%2Fsettings$/);
});

test("a page load renews the sign-in for 7 days; Next.js's prefetches leave the cookie alone", async ({ page }) => {
  const prefetch = page.waitForResponse((res) => res.url().includes("_rsc="));
  await page.goto("/browse");
  // e2e/session.ts puts in a cookie without an expiry: the page load gave it one, 7 days ahead
  const session = (await page.context().cookies()).find((c) => c.name === SESSION_COOKIE);
  expect(Math.abs(session!.expires * 1000 - (Date.now() + 7 * 24 * 60 * 60 * 1000))).toBeLessThan(5 * 60 * 1000);
  expect((await (await prefetch).headerValue("set-cookie")) ?? "").not.toContain(`${SESSION_COOKIE}=`);
});

test("Sign out holds when a request sent before it is answered after it", async ({ page }) => {
  // Next.js prefetches links in the background: the bar's as the page loads, the menu's as it opens. On a slow
  // phone one of them can still be on its way when Sign out answers. Hold their answers like a slow network would,
  // and let them land on the old page after Sign out's answer, before /signin loads.
  const held: (() => Promise<void>)[] = [];
  await page.route(/[?&]_rsc=/, async (route) => {
    const response = await route.fetch(); // the app answers now, while the session is still valid
    held.push(() => route.fulfill({ response }).catch(() => {})); // the page may have aborted it meanwhile
  });
  await page.route(/\/signin(\?|$)/, async (route) => {
    await Promise.all(held.splice(0).map((land) => land()));
    await route.continue();
  });
  await page.goto("/settings");
  await expect.poll(() => held.length).toBeGreaterThan(0);
  await page.getByRole("main").getByRole("button", { name: "Sign out" }).click();
  await page.waitForURL(/\/signin/);
  expect((await page.context().cookies()).map((c) => c.name)).not.toContain(SESSION_COOKIE);
  await page.goto("/settings");
  await expect(page).toHaveURL(/\/signin\?callbackUrl=%2Fsettings$/);
});

test("every bar ends with the menu: pages with their own actions and a missing file's preview too", async ({ page }) => {
  for (const url of ["/browse", "/browse/duplicates", "/storage", "/tools", "/settings", "/preview?path=papers%2Fnotes.txt", "/preview?path=papers%2Fmissing.txt"]) {
    await page.goto(url);
    const bar = page.getByRole("banner");
    await expect(accountButton(page), url).toBeVisible();
    // the last control in the bar
    const last = await bar.locator("a, button").evaluateAll((els) => els.filter((el) => (el as HTMLElement).offsetParent).at(-1)?.getAttribute("aria-label"));
    expect(last, url).toBe("Account");
  }
  await expect(page.getByRole("heading", { name: "File not found" })).toBeVisible();
});

test("on a 390 px phone the preview bar keeps one row, room for the title and a 44 px avatar, and the menu fits", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto(LONG_NAME);
  const bar = page.getByRole("banner");
  const account = (await accountButton(page).boundingBox())!;
  const title = (await bar.getByRole("heading").boundingBox())!;
  expect((await bar.boundingBox())!.height).toBeLessThanOrEqual(57); // one 56 px row and its border
  expect(await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)).toBeLessThanOrEqual(0);
  expect(Math.min(account.width, account.height)).toBeGreaterThanOrEqual(44);
  expect(account.x + account.width).toBeLessThanOrEqual(390);
  expect(title.width).toBeGreaterThanOrEqual(120); // about 15 characters of the file name
  await expect(bar.getByRole("button", { name: "More actions" })).toBeVisible();
  await expect(bar.getByRole("link", { name: "Download" })).toBeVisible();

  await accountButton(page).click();
  const menu = (await accountMenu(page).boundingBox())!;
  expect(menu.x).toBeGreaterThanOrEqual(0);
  expect(menu.x + menu.width).toBeLessThanOrEqual(390);
  for (const item of await accountMenu(page).locator("a, button").all()) {
    expect((await item.boundingBox())!.height).toBeGreaterThanOrEqual(44);
  }
  // opening the account menu closes the More menu, and the other way round: one popover at a time
  await bar.getByRole("button", { name: "More actions" }).click();
  await expect(accountMenu(page)).toBeHidden();
  await expect(page.getByRole("group", { name: "File actions" })).toBeVisible();
});
