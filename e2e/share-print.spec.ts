import { expect, test, type Page } from "@playwright/test";
import { signInAs } from "./session";

// Made-up bytes served for the download route: no GitHub access.
const PNG_1PX = Buffer.from(
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==",
  "base64",
);
const PDF_MIN = "%PDF-1.1\n1 0 obj<</Type/Catalog/Pages 2 0 R>>endobj\n2 0 obj<</Type/Pages/Kids[]/Count 0>>endobj\ntrailer<</Root 1 0 R>>\n%%EOF\n";

type Shared = { files: { name: string; type: string; size: number }[]; keys: string[] };
type Win = Window & { __shared?: Shared[]; __shareFailsOnce?: boolean; __printed?: number };

async function serveFile(page: Page, body: Buffer | string) {
  await page.route("**/api/download?*", (route) => route.fulfill({ status: 200, body }));
}

/** A browser that can share files, recording what it is given; `failOnce` refuses the first call as iOS does. */
async function stubShare(page: Page, { failOnce = false } = {}) {
  await page.addInitScript((failOnce) => {
    const w = window as Win;
    w.__shared = [];
    w.__shareFailsOnce = failOnce;
    Object.defineProperty(navigator, "canShare", { value: (data: ShareData) => Boolean(data.files?.length) });
    Object.defineProperty(navigator, "share", {
      value: async (data: ShareData) => {
        if (w.__shareFailsOnce) {
          w.__shareFailsOnce = false;
          throw new DOMException("No user gesture", "NotAllowedError");
        }
        w.__shared!.push({ files: [...(data.files ?? [])].map((f) => ({ name: f.name, type: f.type, size: f.size })), keys: Object.keys(data) });
      },
    });
  }, failOnce);
}

/** Counts print() calls in frames instead of opening the dialog. */
async function stubPrint(page: Page) {
  await page.addInitScript(() => {
    const w = window as Win;
    w.__printed = 0;
    // Swapped in whenever the app reaches for a frame's window, so it holds whether or not the frame's load event fired.
    const real = Object.getOwnPropertyDescriptor(HTMLIFrameElement.prototype, "contentWindow")!;
    Object.defineProperty(HTMLIFrameElement.prototype, "contentWindow", {
      get() {
        const win = real.get!.call(this) as Window | null;
        if (win) win.print = () => void w.__printed!++;
        return win;
      },
    });
  });
}

test.beforeEach(async ({ context }) => {
  await signInAs(context, "1001");
});

test("shares the file itself, never a link", async ({ page }) => {
  await stubShare(page);
  await serveFile(page, PDF_MIN);
  await page.goto("/preview?path=papers%2Fform.pdf");
  await page.getByRole("button", { name: "Share" }).click();
  await expect.poll(() => page.evaluate(() => (window as Win).__shared)).toEqual([
    { files: [{ name: "form.pdf", type: "application/pdf", size: PDF_MIN.length }], keys: ["files"] },
  ]);
});

test("asks for one more tap when the browser refuses a share after the fetch", async ({ page }) => {
  await stubShare(page, { failOnce: true });
  await serveFile(page, PNG_1PX);
  await page.goto("/preview?path=papers%2Fscan.png");
  await page.getByRole("button", { name: "Share" }).click();
  await page.getByRole("button", { name: "Tap to share" }).click();
  await expect.poll(() => page.evaluate(() => (window as Win).__shared?.[0]?.files)).toEqual([{ name: "scan.png", type: "image/png", size: PNG_1PX.length }]);
  await expect(page.getByRole("button", { name: "Share" })).toBeVisible();
});

test("hides Share where the browser cannot share files", async ({ page }) => {
  await serveFile(page, PDF_MIN);
  await page.goto("/preview?path=papers%2Fform.pdf");
  await expect(page.getByRole("button", { name: "Copy link to this file" })).toBeVisible();
  await expect(page.getByRole("button", { name: "Share" })).toHaveCount(0);
});

test("prints an image from a hidden frame and replaces it on the next print", async ({ page }) => {
  await stubPrint(page);
  await serveFile(page, PNG_1PX);
  await page.goto("/preview?path=papers%2Fscan.png");
  const frames = page.locator("iframe[title='Print']");
  await page.getByRole("button", { name: "Print" }).click();
  await expect.poll(() => page.evaluate(() => (window as Win).__printed)).toBe(1);
  await expect(frames).toHaveCount(1);
  expect(await frames.evaluate((f: HTMLIFrameElement) => f.contentDocument?.querySelector("img")?.naturalWidth)).toBe(1);
  await page.getByRole("button", { name: "Print" }).click();
  await expect.poll(() => page.evaluate(() => (window as Win).__printed)).toBe(2);
  await expect(frames).toHaveCount(1);
  // leaving the preview removes the frame
  await page.getByRole("link", { name: "Back to folder" }).click();
  await page.waitForURL(/\/browse/);
  await expect(frames).toHaveCount(0);
});

test("prints a PDF from a frame on a blob: URL", async ({ page }) => {
  await stubPrint(page);
  await serveFile(page, PDF_MIN);
  await page.goto("/preview?path=papers%2Fform.pdf");
  await page.getByRole("button", { name: "Print" }).click();
  await expect(page.locator("iframe[title='Print']")).toHaveAttribute("src", /^blob:/);
  // a PDF frame may never fire load, so print can wait for the 10 s fallback
  await expect.poll(() => page.evaluate(() => (window as Win).__printed), { timeout: 15_000 }).toBe(1);
});

test("offers no Print for text", async ({ page }) => {
  await serveFile(page, "plain notes");
  await page.goto("/preview?path=papers%2Fnotes.txt");
  await expect(page.getByText("plain notes")).toBeVisible();
  await expect(page.getByRole("button", { name: "Print" })).toHaveCount(0);
});

test("folds the actions into a More menu on a phone", async ({ browser }) => {
  const context = await browser.newContext({ viewport: { width: 390, height: 844 } });
  await signInAs(context, "1001");
  const page = await context.newPage();
  await stubShare(page);
  // An image, not a PDF: Chromium's PDF viewer takes focus when it loads, at a random moment, which broke the
  // Esc and focus-return checks below now and then.
  await serveFile(page, PNG_1PX);
  await page.goto("/preview?path=papers%2Fa%20rather%20long%20made-up%20file%20name.png");
  const more = page.getByRole("button", { name: "More actions" });
  await expect(page.getByRole("link", { name: "Download" })).toBeVisible();
  await expect(page.getByRole("button", { name: "Print" })).toBeHidden();
  const title = await page.getByRole("heading").boundingBox();
  // the logo, back arrow, More, Download and the account menu (on every bar) leave the name about 130 px; one more
  // inline button would take 48
  expect(title!.width).toBeGreaterThan(120);

  await more.click();
  for (const name of ["Pin to home", "Share", "Print", "Copy link to this file", "Compress or convert"]) {
    await expect(page.getByRole("button", { name })).toBeVisible();
  }
  await expect(page.getByRole("button", { name: "Share a link" })).toHaveCount(0); // no SHARE_SECRET in this app
  await page.keyboard.press("Escape");
  await expect(page.getByRole("button", { name: "Print" })).toBeHidden();
  await expect(more).toBeFocused();

  await more.click();
  await page.getByRole("button", { name: "Share" }).click();
  await expect.poll(() => page.evaluate(() => (window as Win).__shared?.length)).toBe(1);
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
  expect(overflow).toBeLessThanOrEqual(0);
  await context.close();
});
