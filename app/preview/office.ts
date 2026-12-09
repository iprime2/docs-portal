// Browser-only (DOMParser): reads Word and Excel files as plain data, never as HTML. Loaded only when such a
// file is previewed.
import { unzipSync } from "fflate";
import { ROW_LIMIT } from "@/lib/csv";

/** Columns shown per sheet; a stray far-right cell must not make a table thousands of columns wide. */
export const COLUMN_LIMIT = 100;
const PART_LIMIT = 64 * 1024 * 1024; // an XML part this large unzipped is not previewed

export type Run = { text: string; bold?: boolean; italic?: boolean };
export type DocBlock =
  | { type: "p"; heading?: number; list?: { level: number; marker: string }; runs: Run[] }
  | { type: "table"; rows: DocBlock[][][] };
export type Sheet = { name: string; rows: string[][]; more: boolean };

/** The files inside an Office zip, unzipped only if their name is wanted. */
function unzip(bytes: Uint8Array, wanted: (name: string) => boolean): Map<string, Document> {
  let files: Record<string, Uint8Array>;
  try {
    files = unzipSync(bytes, { filter: (f) => wanted(f.name) && f.originalSize <= PART_LIMIT });
  } catch {
    fail(); // not a zip, so not a Word or Excel file
  }
  const parser = new DOMParser();
  const text = new TextDecoder();
  return new Map(Object.entries(files).map(([name, data]) => [name, parser.parseFromString(text.decode(data), "application/xml")]));
}

// Office XML uses the same few prefixes everywhere; match on local names so the namespace URI does not matter.
const kids = (el: Element, name?: string) => Array.from(el.children).filter((c) => !name || c.localName === name);
const kid = (el: Element | undefined, name: string) => (el ? kids(el, name)[0] : undefined);
const all = (el: Element | Document, name: string) => Array.from(el.getElementsByTagName("*")).filter((c) => c.localName === name);
const attr = (el: Element | undefined, name: string) => (el ? Array.from(el.attributes).find((a) => a.localName === name)?.value : undefined);
const on = (el: Element | undefined) => !!el && !["0", "false", "none"].includes(attr(el, "val") ?? "");

/** A Word document's paragraphs (with headings and list items) and tables, as text. */
export function parseDocx(bytes: Uint8Array): DocBlock[] {
  const parts = unzip(bytes, (n) => ["word/document.xml", "word/styles.xml", "word/numbering.xml"].includes(n));
  const body = all(parts.get("word/document.xml") ?? fail(), "body")[0] ?? fail();

  // Style ids are localized ("Heading1", "Berschrift1", ...); their names are not ("heading 1").
  const headings = new Map<string, number>();
  for (const s of all(parts.get("word/styles.xml") ?? body, "style")) {
    const name = attr(kid(s, "name"), "val")?.toLowerCase() ?? "";
    const level = name === "title" ? 1 : Number(/^heading ([1-6])$/.exec(name)?.[1]);
    if (level) headings.set(attr(s, "styleId") ?? "", level);
  }

  // List formats: numId -> abstractNumId -> each level's numFmt ("bullet", "decimal", ...).
  const numbering = parts.get("word/numbering.xml");
  const formats = new Map<string, Map<string, string>>();
  if (numbering) {
    const abstract = new Map(all(numbering, "abstractNum").map((a) => [attr(a, "abstractNumId"), new Map(kids(a, "lvl").map((l) => [attr(l, "ilvl") ?? "0", attr(kid(l, "numFmt"), "val") ?? "bullet"]))]));
    for (const n of all(numbering, "num")) formats.set(attr(n, "numId") ?? "", abstract.get(attr(kid(n, "abstractNumId"), "val")) ?? new Map());
  }
  const counters = new Map<string, number>();

  function paragraph(p: Element): DocBlock {
    const props = kid(p, "pPr");
    const heading = headings.get(attr(kid(props, "pStyle"), "val") ?? "");
    const num = kid(props, "numPr");
    let list: { level: number; marker: string } | undefined;
    const numId = attr(kid(num, "numId"), "val");
    if (numId && numId !== "0") {
      const level = Number(attr(kid(num, "ilvl"), "val") ?? 0);
      const format = formats.get(numId)?.get(String(level)) ?? "bullet";
      const key = `${numId}:${level}`;
      const count = (counters.get(key) ?? 0) + 1;
      counters.set(key, count);
      for (const k of counters.keys()) if (k.startsWith(`${numId}:`) && Number(k.split(":")[1]) > level) counters.delete(k);
      list = { level, marker: format === "bullet" || format === "none" ? "•" : `${count}.` };
    }
    const runs: Run[] = [];
    (function walk(el: Element) {
      for (const c of kids(el)) {
        if (c.localName === "r") {
          const rp = kid(c, "rPr");
          const text = kids(c)
            .map((t) => (t.localName === "t" ? t.textContent : t.localName === "tab" ? "\t" : t.localName === "br" || t.localName === "cr" ? "\n" : ""))
            .join("");
          if (text) runs.push({ text, bold: on(kid(rp, "b")), italic: on(kid(rp, "i")) });
        } else if (!["pPr", "del", "moveFrom"].includes(c.localName)) walk(c); // hyperlinks, insertions, fields: their text
      }
    })(p);
    return { type: "p", heading, list, runs };
  }

  function content(el: Element): DocBlock[] {
    return kids(el).flatMap((c): DocBlock[] => {
      if (c.localName === "p") return [paragraph(c)];
      if (c.localName === "tbl") return [{ type: "table", rows: kids(c, "tr").map((tr) => kids(tr, "tc").map(content)) }];
      if (c.localName === "sdt") {
        const inner = kid(c, "sdtContent");
        return inner ? content(inner) : [];
      }
      return [];
    });
  }
  return content(body);
}

/** An Excel workbook's sheets, as text cells (numbers as stored: dates show as day numbers). */
export function parseXlsx(bytes: Uint8Array): Sheet[] {
  const parts = unzip(bytes, (n) => ["xl/workbook.xml", "xl/_rels/workbook.xml.rels", "xl/sharedStrings.xml"].includes(n) || /^xl\/worksheets\/[^/]+\.xml$/.test(n));
  const book = parts.get("xl/workbook.xml") ?? fail();
  const rels = parts.get("xl/_rels/workbook.xml.rels");
  const targets = new Map((rels ? all(rels, "Relationship") : []).map((r) => [attr(r, "Id"), attr(r, "Target") ?? ""]));
  const strings = all(parts.get("xl/sharedStrings.xml") ?? book, "si").map(cellText);

  return all(book, "sheet").map((s) => {
    const target = targets.get(attr(s, "id")) ?? "";
    const doc = parts.get(target.startsWith("/") ? target.slice(1) : `xl/${target}`);
    const rows: string[][] = [];
    let more = false;
    for (const row of doc ? all(doc, "row") : []) {
      const index = Number(attr(row, "r")) - 1 || rows.length;
      if (index >= ROW_LIMIT) {
        more = true;
        break;
      }
      const cells: string[] = [];
      for (const c of kids(row, "c")) {
        const col = column(attr(c, "r")) ?? cells.length;
        if (col >= COLUMN_LIMIT) {
          more = true;
          continue;
        }
        const type = attr(c, "t");
        const v = kid(c, "v")?.textContent ?? "";
        cells[col] = type === "s" ? (strings[Number(v)] ?? "") : type === "inlineStr" ? cellText(kid(c, "is")) : type === "b" ? (v === "1" ? "TRUE" : "FALSE") : v;
      }
      while (rows.length < index) rows.push([]);
      rows[index] = Array.from(cells, (c) => c ?? "");
    }
    return { name: attr(s, "name") ?? "Sheet", rows, more };
  });
}

/** A string item's text, leaving out phonetic hints. */
function cellText(el: Element | undefined): string {
  return el ? all(el, "t").filter((t) => t.parentElement?.localName !== "rPh").map((t) => t.textContent).join("") : "";
}

/** "C7" -> 2 (zero-based column). */
function column(ref: string | undefined): number | undefined {
  const letters = /^[A-Z]+/.exec(ref ?? "")?.[0];
  if (!letters) return undefined;
  return [...letters].reduce((n, ch) => n * 26 + ch.charCodeAt(0) - 64, 0) - 1;
}

function fail(): never {
  throw new Error("Could not read this file. Download it instead.");
}
