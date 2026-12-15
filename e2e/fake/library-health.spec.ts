import { expect, test, type Page } from "@playwright/test";
import { signInAs } from "../session";

// The settings page's library, sign-in and version facts against e2e/fake-github.mts (repository e2e/docs, whose
// made-up token expires in 30 days, so the home page does not warn). Made-up files only.

const DAY_PATTERN = String.raw`\d{1,2} [A-Z][a-z]{2} \d{4}`; // "14 Jan 2027"
/** A status row's value, by its exact term. */
const status = (page: Page, term: string) => page.locator("dl > div", { has: page.locator("dt").getByText(term, { exact: true }) }).locator("dd");

test.beforeEach(async ({ context }) => {
  await signInAs(context, "1001");
});

test("settings shows the library's facts, the sign-in and the version, and nothing editable or named", async ({ page }) => {
  await page.goto("/settings");
  const library = page.getByRole("region", { name: "Library" });
  // 10 files in the fake; papers/my-secret.txt and .env are hidden by the built-in deny-list
  await expect(status(page, "Files")).toHaveText(/^8 files · \d+ B$/);
  await expect(status(page, "Updated")).toHaveText(/^(just now|1 min ago)$/);
  await expect(status(page, "GitHub token")).toHaveText(new RegExp(`^Expires in 30 days\\s*${DAY_PATTERN}$`));
  await expect(status(page, "Hidden by the deny-list")).toHaveText("2 files");
  await expect(library.locator("dt").getByText("File list", { exact: true })).toHaveCount(0); // the tree is complete

  await expect(status(page, "Signed in until")).toHaveText(new RegExp(`^${DAY_PATTERN}\\s*Each visit renews it for 7 days$`));
  const signIn = page.getByRole("region", { name: "Sign-in" });
  await expect(signIn).toContainText("To sign out everywhere, set a new AUTH_SECRET in Vercel and redeploy");
  await expect(signIn).toContainText("Share links use SHARE_SECRET instead"); // the fake apps have share links on
  await expect(signIn.getByRole("link", { name: "How" })).toHaveAttribute("href", /#operate-it$/);
  await expect(status(page, "Version")).toHaveText(/^(local\s*Not deployed on Vercel|[0-9a-f]{7}\s*The deployed commit)$/);

  const main = page.getByRole("main");
  // nothing editable in these read-only sections ("This device" has its own controls)
  for (const region of [library, signIn, page.getByRole("region", { name: "App" })]) await expect(region.locator("input, select, textarea, button")).toHaveCount(0);
  for (const name of ["e2e/docs", "papers", "notes.txt", "my-secret", ".env", "fake-github-token"]) await expect(main).not.toContainText(name);
});

test("the home page does not warn about a token with 30 days left", async ({ page }) => {
  await page.goto("/browse");
  await expect(page.getByRole("region", { name: "Folders" })).toBeVisible();
  await expect(page.getByRole("status").filter({ hasText: "GitHub token" })).toHaveCount(0);
});
