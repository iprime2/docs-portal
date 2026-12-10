import { expect, test, type Page } from "@playwright/test";
import { strToU8, zipSync } from "fflate";
import { signInAs } from "./session";

// Markdown, CSV, Word and Excel previews, from made-up files served in place of the download route.
async function serveFile(page: Page, body: Buffer | string | Uint8Array) {
  await page.route("**/api/download?*", (route) => route.fulfill({ status: 200, body: Buffer.from(body) }));
}

const pwned = (page: Page) => page.evaluate(() => (window as unknown as { pwned?: number }).pwned);

const W = 'xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"';
/** A made-up Word file: the given body, a heading style and a bullet and a numbered list. */
function docx(body: string) {
  return zipSync({
    "word/document.xml": strToU8(`<?xml version="1.0"?><w:document ${W}><w:body>${body}</w:body></w:document>`),
    "word/styles.xml": strToU8(`<w:styles ${W}><w:style w:styleId="Kop1"><w:name w:val="heading 1"/></w:style></w:styles>`),
    "word/numbering.xml": strToU8(
      `<w:numbering ${W}><w:abstractNum w:abstractNumId="0"><w:lvl w:ilvl="0"><w:numFmt w:val="bullet"/></w:lvl></w:abstractNum>` +
        `<w:abstractNum w:abstractNumId="1"><w:lvl w:ilvl="0"><w:numFmt w:val="decimal"/></w:lvl></w:abstractNum>` +
        `<w:num w:numId="1"><w:abstractNumId w:val="0"/></w:num><w:num w:numId="2"><w:abstractNumId w:val="1"/></w:num></w:numbering>`,
    ),
  });
}
const p = (text: string, props = "", run = "") => `<w:p><w:pPr>${props}</w:pPr><w:r><w:rPr>${run}</w:rPr><w:t xml:space="preserve">${text}</w:t></w:r></w:p>`;
const item = (text: string, numId: number) => p(text, `<w:numPr><w:ilvl w:val="0"/><w:numId w:val="${numId}"/></w:numPr>`);

const S = 'xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"';
/** A made-up Excel file with two sheets, shared and inline strings, numbers and a gap. */
function xlsx() {
  return zipSync({
    "xl/workbook.xml": strToU8(`<workbook ${S}><sheets><sheet name="Budget" sheetId="1" r:id="rId1"/><sheet name="Notes" sheetId="2" r:id="rId2"/></sheets></workbook>`),
    "xl/_rels/workbook.xml.rels": strToU8(
      `<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Target="worksheets/sheet1.xml"/><Relationship Id="rId2" Target="/xl/worksheets/sheet2.xml"/></Relationships>`,
    ),
    "xl/sharedStrings.xml": strToU8(`<sst ${S}><si><t>Item</t></si><si><t>Cost</t></si><si><r><t>Made-up </t></r><r><t>lamp</t></r></si></sst>`),
    "xl/worksheets/sheet1.xml": strToU8(
      `<worksheet ${S}><sheetData><row r="1"><c r="A1" t="s"><v>0</v></c><c r="B1" t="s"><v>1</v></c></row>` +
        `<row r="2"><c r="A2" t="s"><v>2</v></c><c r="C2"><v>12.5</v></c></row></sheetData></worksheet>`,
    ),
    "xl/worksheets/sheet2.xml": strToU8(`<worksheet ${S}><sheetData><row r="1"><c r="A1" t="inlineStr"><is><t>&lt;script&gt;window.pwned=1&lt;/script&gt;</t></is></c></row></sheetData></worksheet>`),
  });
}

test.beforeEach(async ({ context }) => {
  await signInAs(context, "1001");
});

test("shows Markdown formatted", async ({ page }) => {
  await serveFile(page, "# Made-up notes\n\nSome **bold** text and a [site](https://example.com/).\n\n- first\n- second\n\n| Col | Val |\n|---|---|\n| a | 1 |\n");
  await page.goto("/preview?path=papers%2Fnotes.md");
  await expect(page.getByRole("heading", { name: "Made-up notes", level: 1 })).toBeVisible();
  await expect(page.locator("main strong")).toHaveText("bold");
  await expect(page.getByRole("link", { name: "site" })).toHaveAttribute("rel", "noopener noreferrer");
  await expect(page.locator("main").getByRole("listitem")).toHaveText(["first", "second"]);
  await expect(page.getByRole("cell", { name: "1" })).toBeVisible();
});

test("never runs script from Markdown", async ({ page }) => {
  await serveFile(
    page,
    '<script>window.pwned = 1</script>\n\n<img src="x" onerror="window.pwned = 2">\n\n[click](javascript:window.pwned=3)\n\n<iframe src="/browse"></iframe>\n\n![pic](https://example.com/p.png)',
  );
  await page.goto("/preview?path=papers%2Fevil.md");
  await expect(page.getByText("<script>window.pwned = 1</script>")).toBeVisible();
  await expect(page.locator("main script, main img, main iframe, main a[href^='javascript']")).toHaveCount(0);
  await page.getByText("click", { exact: true }).click();
  expect(await pwned(page)).toBeUndefined();
});

test("shows CSV as a table, quoted commas and newlines included, capped at 1,000 rows", async ({ page }) => {
  const rows = Array.from({ length: 1500 }, (_, i) => `row ${i + 1},${i}`);
  await serveFile(page, `Name,Note\n"Doe, Jane","two\nlines"\n${rows.join("\n")}\n`);
  await page.goto("/preview?path=papers%2Flist.csv");
  await expect(page.getByRole("columnheader")).toHaveText(["Name", "Note"]);
  await expect(page.getByRole("cell", { name: "Doe, Jane" })).toBeVisible();
  await expect(page.getByRole("row")).toHaveCount(1000);
  await expect(page.getByText("Only the first 1,000 rows are shown")).toBeVisible();
});

test("shows TSV as a table", async ({ page }) => {
  await serveFile(page, "A\tB\nx, y\t2\n");
  await page.goto("/preview?path=papers%2Flist.tsv");
  await expect(page.getByRole("columnheader")).toHaveText(["A", "B"]);
  await expect(page.getByRole("cell", { name: "x, y" })).toBeVisible();
});

test("shows a Word file's text with headings, lists and tables", async ({ page }) => {
  await serveFile(
    page,
    docx(
      p("Made-up letter", '<w:pStyle w:val="Kop1"/>') +
        p("Dear reader, ") +
        p("bold words", "", "<w:b/>") +
        item("apples", 1) +
        item("first step", 2) +
        item("second step", 2) +
        `<w:tbl><w:tr><w:tc>${p("cell A")}</w:tc><w:tc>${p("cell B")}</w:tc></w:tr></w:tbl>`,
    ),
  );
  await page.goto("/preview?path=papers%2Fletter.docx");
  await expect(page.getByRole("heading", { name: "Made-up letter", level: 1 })).toBeVisible();
  await expect(page.locator("main strong")).toHaveText("bold words");
  await expect(page.getByText("apples")).toBeVisible();
  await expect(page.locator("main p", { hasText: "second step" })).toContainText("2.");
  await expect(page.getByRole("cell", { name: "cell B" })).toBeVisible();
});

test("never runs script from a Word file", async ({ page }) => {
  await serveFile(page, docx(p("&lt;script&gt;window.pwned = 1&lt;/script&gt;") + p('&lt;img src=x onerror="window.pwned = 2"&gt;')));
  await page.goto("/preview?path=papers%2Fevil.docx");
  await expect(page.getByText("<script>window.pwned = 1</script>")).toBeVisible();
  await expect(page.locator("main script, main img")).toHaveCount(0);
  expect(await pwned(page)).toBeUndefined();
});

test("explains a Word file it cannot read", async ({ page }) => {
  await serveFile(page, "not a zip at all");
  await page.goto("/preview?path=papers%2Fbroken.docx");
  await expect(page.getByText("Could not read this file. Download it instead.")).toBeVisible();
});

test("shows each sheet of an Excel file as a table", async ({ page }) => {
  await serveFile(page, xlsx());
  await page.goto("/preview?path=papers%2Fbudget.xlsx");
  await expect(page.getByRole("heading", { name: "Budget", exact: true })).toBeVisible();
  await expect(page.getByRole("heading", { name: "Notes", exact: true })).toBeVisible();
  const budget = page.locator("section", { has: page.getByRole("heading", { name: "Budget", exact: true }) });
  await expect(budget.getByRole("columnheader")).toHaveText(["Item", "Cost", ""]);
  await expect(budget.getByRole("row").nth(1).getByRole("cell")).toHaveText(["Made-up lamp", "", "12.5"]);
  await expect(page.getByText("<script>window.pwned=1</script>")).toBeVisible();
  expect(await pwned(page)).toBeUndefined();
});
