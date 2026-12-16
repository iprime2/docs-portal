import fs from "node:fs";
import { expect, test, type Page } from "@playwright/test";
import { getDocument } from "pdfjs-dist/legacy/build/pdf.mjs";
import { lockedPdf } from "./locked-pdf";
import { signInAs } from "./session";

// Made-up password and files only.
const PASSWORD = "made-up-secret";
const locked = lockedPdf(PASSWORD);

test.beforeEach(async ({ context }) => {
  await signInAs(context, "1001");
});

async function serve(page: Page, body: Buffer) {
  await page.route("**/api/download?*", (route) => route.fulfill({ status: 200, body }));
}

async function save(page: Page) {
  const [download] = await Promise.all([page.waitForEvent("download"), page.getByRole("link", { name: /^Save / }).click()]);
  return { name: download.suggestedFilename(), bytes: fs.readFileSync((await download.path())!) };
}

/** Opens without a password, or throws pdf.js's PasswordException. */
async function pageCount(bytes: Buffer) {
  const task = getDocument({ data: new Uint8Array(bytes) });
  try {
    return (await task.promise).numPages;
  } finally {
    await task.destroy();
  }
}

/** Every request the page makes, with its body, to check the password is never sent anywhere. */
function recordRequests(page: Page) {
  const sent: string[] = [];
  page.on("request", (r) => sent.push(`${r.url()} ${r.postData() ?? ""}`));
  return sent;
}

test("the made-up fixture needs its password", async () => {
  await expect(pageCount(locked)).rejects.toMatchObject({ name: "PasswordException" });
});

test("removes a PDF's password: a wrong one can be retried, the copy opens without one", async ({ page }) => {
  const sent = recordRequests(page);
  await page.goto("/tools");
  await page.locator("input[type=file]").first().setInputFiles([{ name: "locked.pdf", mimeType: "application/pdf", buffer: locked }]);
  await expect(page.getByText("text won't be selectable", { exact: false }).first()).toBeVisible();
  await page.getByRole("button", { name: "Remove password", exact: true }).click();

  const password = page.getByLabel("Password", { exact: true });
  await expect(password).toHaveAttribute("type", "password");
  await expect(password).toHaveAttribute("autocomplete", "off");
  await password.fill("wrong-guess");
  await page.getByRole("button", { name: "Open", exact: true }).click();
  await expect(page.getByText("That password didn't open it")).toBeVisible();
  await expect(password).toHaveValue("");

  await password.fill(PASSWORD);
  await page.getByRole("button", { name: "Open", exact: true }).click();
  const file = await save(page);
  expect(file.name).toBe("locked-unlocked.pdf");
  expect(await pageCount(file.bytes)).toBe(2);

  await expect(password).toHaveCount(0);
  expect(page.url()).not.toContain(PASSWORD);
  expect(await page.evaluate(() => JSON.stringify({ ...localStorage, ...sessionStorage }))).not.toContain(PASSWORD);
  expect(sent.filter((s) => s.includes(PASSWORD))).toEqual([]);
});

test("asks for the password when compressing a locked PDF; Cancel stops cleanly", async ({ page }) => {
  await serve(page, locked);
  await page.goto("/tools?path=papers%2Flocked.pdf");
  await page.getByRole("button", { name: "Compress PDF" }).click();
  await expect(page.getByLabel("Password", { exact: true })).toBeVisible();
  await page.getByRole("button", { name: "Cancel", exact: true }).click();
  await expect(page.getByLabel("Password", { exact: true })).toHaveCount(0);
  await expect(page.getByRole("status")).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Compress PDF" })).toBeEnabled();

  await page.getByRole("button", { name: "Compress PDF" }).click();
  await page.getByLabel("Password", { exact: true }).fill(PASSWORD);
  await page.getByRole("button", { name: "Open", exact: true }).click();
  const file = await save(page);
  expect(file.name).toBe("locked-small.pdf");
  expect(await pageCount(file.bytes)).toBe(2);
});

test("merges locked PDFs, asking once for each one's password", async ({ page }) => {
  await page.goto("/tools");
  await page.getByLabel("Add files to merge").setInputFiles([
    { name: "first.pdf", mimeType: "application/pdf", buffer: locked },
    { name: "second.pdf", mimeType: "application/pdf", buffer: lockedPdf(PASSWORD, 1) },
  ]);
  await page.getByRole("button", { name: "Merge 2 files" }).click();
  await expect(page.getByText("first.pdf needs a password")).toBeVisible();
  await page.getByLabel("Password", { exact: true }).fill(PASSWORD);
  await page.getByRole("button", { name: "Open", exact: true }).click();
  await expect(page.getByText("second.pdf needs a password")).toBeVisible();
  await page.getByLabel("Password", { exact: true }).fill(PASSWORD);
  await page.getByRole("button", { name: "Open", exact: true }).click();
  const file = await save(page);
  expect(await pageCount(file.bytes)).toBe(3);
});

test("says when there is no password to remove", async ({ page, browser }) => {
  const maker = await browser.newPage();
  await maker.setContent("<h1>Made-up page</h1>");
  const plain = await maker.pdf({ format: "A4" });
  await maker.close();
  await page.goto("/tools");
  await page.locator("input[type=file]").first().setInputFiles([{ name: "open.pdf", mimeType: "application/pdf", buffer: plain }]);
  await page.getByRole("button", { name: "Remove password", exact: true }).click();
  await expect(page.getByText("This PDF opens without a password")).toBeVisible();
  await expect(page.getByRole("link", { name: /^Save / })).toHaveCount(0);
});

test("refuses a locked PDF with too many pages, before drawing any", async ({ page }) => {
  await page.goto("/tools");
  await page.locator("input[type=file]").first().setInputFiles([{ name: "long.pdf", mimeType: "application/pdf", buffer: lockedPdf(PASSWORD, 201) }]);
  await page.getByRole("button", { name: "Remove password", exact: true }).click();
  await page.getByLabel("Password", { exact: true }).fill(PASSWORD);
  await page.getByRole("button", { name: "Open", exact: true }).click();
  await expect(page.getByText("This PDF has 201 pages; up to 200 can be unlocked at once.")).toBeVisible();
});

test("a locked PDF's preview offers to remove the password, in a dialog", async ({ page }) => {
  await serve(page, locked);
  await page.goto("/preview?path=papers%2Flocked.pdf");
  await expect(page.locator("iframe[title='PDF preview']")).toHaveAttribute("src", /^blob:/);
  await expect(page.getByText("This PDF is password-protected")).toBeVisible();
  await page.getByRole("button", { name: "Remove password", exact: true }).click();

  const dialog = page.getByRole("dialog", { name: "Remove password" });
  await dialog.getByLabel("Password", { exact: true }).fill(PASSWORD);
  await dialog.getByRole("button", { name: "Open", exact: true }).click();
  const file = await save(page);
  expect(file.name).toBe("locked-unlocked.pdf");
  expect(await pageCount(file.bytes)).toBe(2);

  await dialog.getByRole("button", { name: "Close" }).click();
  await expect(dialog).toBeHidden();
  await expect(page.getByLabel("Password", { exact: true })).toHaveCount(0);
});
