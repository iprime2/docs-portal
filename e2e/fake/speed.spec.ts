import { expect, test, type Locator, type Page } from "@playwright/test";
import { signInAs } from "../session";

// AGENTS.md's target "pages in under 2 s", checked against the production build and the fake GitHub
// (repository e2e/docs, made-up files only). Real networks and phones are checked by hand: README, "Operate it".
const LIMIT_MS = 2000;

test.use({ viewport: { width: 390, height: 844 } }); // a phone

test.beforeEach(async ({ context }) => {
  await signInAs(context, "1001");
});

/** Opens `url` once untimed (warm server), then times navigation start to `content` being visible. */
async function timeOpen(page: Page, url: string, content: (page: Page) => Promise<void>) {
  await page.goto(url);
  await content(page);
  const start = Date.now();
  await page.goto(url, { waitUntil: "commit" });
  await content(page);
  const ms = Date.now() - start;
  console.log(`speed: ${url} ${ms} ms`);
  test.info().annotations.push({ type: "speed", description: `${url} ${ms} ms` });
  expect(ms, `${url} took ${ms} ms`).toBeLessThan(LIMIT_MS);
}

const visible = (locate: (page: Page) => Locator) => (page: Page) => expect(locate(page)).toBeVisible();

test("the home page shows its folders in under 2 s", async ({ page }) => {
  await timeOpen(page, "/browse", visible((p) => p.getByRole("region", { name: "Folders" }).getByRole("link", { name: /papers/ })));
});

test("a folder shows its files in under 2 s", async ({ page }) => {
  await timeOpen(page, "/browse?dir=papers", visible((p) => p.getByRole("region", { name: "Files" }).getByRole("link", { name: /^notes\.txt/ })));
});

test("search shows its results in under 2 s", async ({ page }) => {
  await timeOpen(page, "/browse?q=soup", visible((p) => p.getByRole("region", { name: "1 match" }).getByRole("link", { name: /^soup\.md recipes/ })));
});

test("an image preview shows the image in under 2 s", async ({ page }) => {
  await timeOpen(page, "/preview?path=papers%2Fscan.png", async (p) => {
    await expect(p.locator("main img")).toBeVisible();
    await expect(p.locator("main img")).toHaveJSProperty("naturalWidth", 1); // the bytes have arrived and decoded
  });
});
