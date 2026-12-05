/** One page of a PDF made of a single JPEG that fills the page. */
export type JpegPage = {
  jpeg: Uint8Array;
  /** Image size in pixels. */
  width: number;
  height: number;
  /** Page size in points (1/72 inch). */
  pageWidth: number;
  pageHeight: number;
};

const A4_LONG_SIDE = 841.89;

/** Page size in points for an image: its shape, with the long side of an A4 page. */
export function fitPage(width: number, height: number): { pageWidth: number; pageHeight: number } {
  const scale = A4_LONG_SIDE / Math.max(width, height);
  return { pageWidth: width * scale, pageHeight: height * scale };
}

const num = (n: number) => String(Math.round(n * 100) / 100);

/**
 * Writes a PDF whose pages are JPEG images (DCTDecode, RGB). Small enough to keep in-house instead of
 * adding a PDF library: catalog, page tree, then a page, content stream and image per page.
 */
export function jpegPdf(pages: JpegPage[]): Uint8Array {
  if (pages.length === 0) throw new Error("a PDF needs at least one page");
  const encoder = new TextEncoder();
  const chunks: Uint8Array[] = [];
  const offsets: number[] = [];
  let length = 0;
  const push = (part: string | Uint8Array) => {
    const bytes = typeof part === "string" ? encoder.encode(part) : part;
    chunks.push(bytes);
    length += bytes.length;
  };
  const object = (id: number, ...parts: (string | Uint8Array)[]) => {
    offsets[id] = length;
    push(`${id} 0 obj\n`);
    parts.forEach(push);
    push("\nendobj\n");
  };

  push("%PDF-1.4\n%");
  push(new Uint8Array([0xe2, 0xe3, 0xcf, 0xd3, 0x0a])); // binary marker for transfer tools
  const pageId = (i: number) => 3 + i * 3;
  object(1, "<< /Type /Catalog /Pages 2 0 R >>");
  object(2, `<< /Type /Pages /Kids [${pages.map((_, i) => `${pageId(i)} 0 R`).join(" ")}] /Count ${pages.length} >>`);
  pages.forEach((p, i) => {
    const id = pageId(i);
    const w = num(p.pageWidth);
    const h = num(p.pageHeight);
    const content = `q ${w} 0 0 ${h} 0 0 cm /Im0 Do Q`;
    object(
      id,
      `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${w} ${h}] /Resources << /XObject << /Im0 ${id + 2} 0 R >> >> /Contents ${id + 1} 0 R >>`,
    );
    object(id + 1, `<< /Length ${content.length} >>\nstream\n${content}\nendstream`);
    object(
      id + 2,
      `<< /Type /XObject /Subtype /Image /Width ${p.width} /Height ${p.height} /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode /Length ${p.jpeg.length} >>\nstream\n`,
      p.jpeg,
      "\nendstream",
    );
  });

  const count = 3 + pages.length * 3;
  const xref = length;
  push(`xref\n0 ${count}\n0000000000 65535 f \n`);
  for (let id = 1; id < count; id++) push(`${String(offsets[id]).padStart(10, "0")} 00000 n \n`);
  push(`trailer\n<< /Size ${count} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF\n`);

  const out = new Uint8Array(length);
  let at = 0;
  for (const c of chunks) {
    out.set(c, at);
    at += c.length;
  }
  return out;
}
