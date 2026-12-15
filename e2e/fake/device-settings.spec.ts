import { expect, test, type Page } from "@playwright/test";
import { signInAs } from "../session";

// The "This device" section of /settings against e2e/fake-github.mts: what this browser keeps in localStorage
// (made-up paths only), clearing it with Undo, and the appearance.

const stored = (page: Page, key: string) => page.evaluate((k) => localStorage.getItem(k), key);
/** The smallest block with the title and a button: one row of the section. */
const row = (page: Page, title: string) =>
  page.getByRole("main").locator("div", { has: page.getByText(title, { exact: true }) }).filter({ has: page.getByRole("button") }).last();
/** The page's background, as light or dark, from its red channel drawn on a canvas (Chrome reports colours as lab()). */
const background = (page: Page) =>
  page.evaluate(() => {
    const c = document.createElement("canvas").getContext("2d")!;
    c.fillStyle = getComputedStyle(document.body).backgroundColor;
    c.fillRect(0, 0, 1, 1);
    return c.getImageData(0, 0, 1, 1).data[0] > 128 ? "light" : "dark";
  });
const LIGHT = "light";
/** Taps an appearance choice: its label, as on a phone (the radio itself is visually hidden). */
const choose = (page: Page, name: string) =>
  page.getByRole("radiogroup", { name: "Appearance" }).locator("label").filter({ hasText: new RegExp(`^${name}$`) }).click();
const DARK = "dark";

test.beforeEach(async ({ context }) => {
  await signInAs(context, "1001", { login: "made-up-owner" });
});

async function seed(page: Page) {
  await page.goto("/settings");
  await page.evaluate(() => {
    localStorage.setItem("recent-files", JSON.stringify(["papers/notes.txt", "recipes/soup.md"]));
    localStorage.setItem("pinned-folders", JSON.stringify(["papers"]));
    localStorage.setItem("pinned-files", JSON.stringify(["papers/notes.txt"]));
    localStorage.setItem("device-prefs", JSON.stringify({ theme: "dark" }));
  });
  await page.reload();
}

test("shows the counts, clears recent files and pins, and Undo puts each back", async ({ page }) => {
  await seed(page);
  const recent = row(page, "Recent files");
  const pinned = row(page, "Pinned");
  await expect(recent).toContainText("2 files");
  await expect(pinned).toContainText("1 folder, 1 file");

  await recent.getByRole("button", { name: "Clear recent" }).click();
  await expect(recent).toContainText("None");
  await expect(recent).toContainText("Cleared.");
  await expect(recent.getByRole("button", { name: "Undo" })).toBeFocused();
  await expect(page.getByRole("status").filter({ hasText: "Recent files cleared." })).toBeAttached();
  expect(await stored(page, "recent-files")).toBeNull();
  await recent.getByRole("button", { name: "Undo" }).click();
  await expect(recent).toContainText("2 files");
  await expect(recent.getByRole("button", { name: "Clear recent" })).toBeFocused();
  expect(JSON.parse((await stored(page, "recent-files"))!)).toEqual(["papers/notes.txt", "recipes/soup.md"]);

  await pinned.getByRole("button", { name: "Clear pins" }).click();
  await expect(pinned).toContainText("None");
  expect(await stored(page, "pinned-folders")).toBeNull();
  expect(await stored(page, "pinned-files")).toBeNull();
  await pinned.getByRole("button", { name: "Undo" }).click();
  await expect(pinned).toContainText("1 folder, 1 file");

  // a clear without Undo stays cleared, and the home page shows no Recent list
  await recent.getByRole("button", { name: "Clear recent" }).click();
  await page.goto("/browse");
  await expect(page.getByRole("heading", { name: "Pinned", exact: true })).toBeVisible();
  await expect(page.getByRole("heading", { name: "Recent", exact: true })).toHaveCount(0);
});

test("Clear this device removes everything the app keeps here, keeps you signed in, and Undo restores it", async ({ page }) => {
  await seed(page);
  await expect(page.locator("html")).toHaveAttribute("data-theme", "dark");
  const device = row(page, "Clear this device");
  await expect(device).toContainText("It does not sign you out.");
  await device.getByRole("button", { name: "Clear this device" }).click();
  for (const key of ["recent-files", "pinned-folders", "pinned-files", "device-prefs"]) expect(await stored(page, key), key).toBeNull();
  await expect(page.locator("html")).not.toHaveAttribute("data-theme");
  await expect(page.getByRole("radio", { name: "System" })).toBeChecked();
  await expect(row(page, "Recent files")).toContainText("None");

  await device.getByRole("button", { name: "Undo" }).click();
  await expect(row(page, "Recent files")).toContainText("2 files");
  await expect(row(page, "Pinned")).toContainText("1 folder, 1 file");
  await expect(page.getByRole("radio", { name: "Dark" })).toBeChecked();
  await expect(page.locator("html")).toHaveAttribute("data-theme", "dark");

  await device.getByRole("button", { name: "Clear this device" }).click();
  await page.reload();
  await expect(page).toHaveURL(/\/settings$/); // still signed in
  await expect(row(page, "Recent files")).toContainText("None");
});

test.describe("on a light device", () => {
  test.use({ colorScheme: "light" });

  test("Dark and Light override the device, from the first paint after a reload, and System follows it again", async ({ page }) => {
    // the theme <html> has when <body> starts, before anything can be painted
    await page.addInitScript(() => {
      new MutationObserver((_, observer) => {
        if (!document.body) return;
        (window as unknown as { firstTheme: string | null }).firstTheme = document.documentElement.getAttribute("data-theme");
        observer.disconnect();
      }).observe(document, { childList: true, subtree: true });
    });
    await page.goto("/settings");
    expect(await background(page)).toBe(LIGHT);
    await expect(page.getByRole("radio", { name: "System" })).toBeChecked();

    await choose(page, "Dark");
    await expect(page.locator("html")).toHaveAttribute("data-theme", "dark");
    expect(await background(page)).toBe(DARK);
    await page.reload();
    expect(await page.evaluate(() => (window as unknown as { firstTheme: string | null }).firstTheme)).toBe("dark");
    await expect(page.getByRole("radio", { name: "Dark" })).toBeChecked();
    expect(await background(page)).toBe(DARK);

    // and on other pages, after a client-side navigation too
    await page.getByRole("link", { name: "Back to all files" }).click();
    await expect(page).toHaveURL(/\/browse$/);
    expect(await background(page)).toBe(DARK);
    await page.goBack();

    await choose(page, "System");
    await expect(page.locator("html")).not.toHaveAttribute("data-theme");
    expect(await background(page)).toBe(LIGHT);
    await page.reload();
    expect(await page.evaluate(() => (window as unknown as { firstTheme: string | null }).firstTheme)).toBeNull();
  });

  test("a corrupt stored theme is ignored", async ({ page }) => {
    await page.goto("/settings");
    await page.evaluate(() => localStorage.setItem("device-prefs", '{"theme":"neon"'));
    await page.reload();
    await expect(page.getByRole("radio", { name: "System" })).toBeChecked();
    await expect(page.locator("html")).not.toHaveAttribute("data-theme");
    expect(await background(page)).toBe(LIGHT);
  });
});

test.describe("on a dark device", () => {
  test.use({ colorScheme: "dark" });

  test("Light overrides it, chosen by keyboard", async ({ page }) => {
    await page.goto("/settings");
    expect(await background(page)).toBe(DARK);
    await page.getByRole("radio", { name: "System" }).focus();
    await page.keyboard.press("ArrowRight");
    await expect(page.getByRole("radio", { name: "Light" })).toBeChecked();
    await expect(page.getByRole("radio", { name: "Light" })).toBeFocused();
    expect(await background(page)).toBe(LIGHT);
    await page.reload();
    expect(await background(page)).toBe(LIGHT);
  });
});

test("fits a 390 px phone, with 44 px targets", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await seed(page);
  expect(await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)).toBeLessThanOrEqual(0);
  const section = page.getByRole("region", { name: "This device" });
  await expect(row(page, "Recent files")).toContainText("2 files");
  const targets = section.locator("button, label:has(input[type=radio])");
  expect(await targets.count()).toBe(6);
  for (const target of await targets.all()) {
    const box = (await target.boundingBox())!;
    expect(box.height).toBeGreaterThanOrEqual(44);
    expect(box.x + box.width).toBeLessThanOrEqual(390);
  }
});

test("the compress and convert tools start at the last options chosen in this browser", async ({ page }) => {
  await page.goto("/tools?path=papers%2Fscan.png");
  await page.getByLabel("Format").selectOption({ label: "WebP" });
  await page.getByLabel("Size limit").selectOption({ label: "Under 100 KB" });
  await page.reload();
  await expect(page.getByLabel("Format")).toHaveValue("image/webp");
  await expect(page.getByLabel("Size limit")).toHaveValue(String(100 * 1024));
  await expect(page.getByLabel("Longest side")).toHaveValue("2000"); // never chosen: the default
});
