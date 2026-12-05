import { getDocument } from "pdfjs-dist/legacy/build/pdf.mjs";
import { describe, expect, it } from "vitest";
import { fitPage, jpegPdf } from "@/lib/pdf-writer";

const fakeJpeg = (n: number) => new Uint8Array([0xff, 0xd8, ...new Array(n).fill(7), 0xff, 0xd9]);
const pages = [
  { jpeg: fakeJpeg(10), width: 100, height: 200, pageWidth: 300, pageHeight: 600.5 },
  { jpeg: fakeJpeg(3), width: 40, height: 30, pageWidth: 841.89, pageHeight: 631.42 },
];

describe("jpegPdf", () => {
  const pdf = jpegPdf(pages);
  const text = new TextDecoder("latin1").decode(pdf);

  it("has a valid cross-reference table: every offset starts its object", () => {
    const xrefAt = Number(text.match(/startxref\n(\d+)\n%%EOF\n$/)![1]);
    expect(text.slice(xrefAt, xrefAt + 4)).toBe("xref");
    const entries = text.slice(xrefAt).split("\n").slice(3, 3 + 7);
    expect(entries).toHaveLength(7);
    entries.forEach((line, i) => {
      const offset = Number(line.slice(0, 10));
      expect(text.slice(offset, offset + `${i + 1} 0 obj`.length)).toBe(`${i + 1} 0 obj`);
    });
    expect(text).toContain("/Size 9 /Root 1 0 R");
  });

  it("embeds each JPEG unchanged with its stream length", () => {
    expect(text).toContain(`/Width 100 /Height 200 /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode /Length 14 >>`);
    const at = text.indexOf("/Length 14 >>\nstream\n") + "/Length 14 >>\nstream\n".length;
    expect(Array.from(pdf.slice(at, at + 14))).toEqual(Array.from(pages[0].jpeg));
  });

  it("opens in pdf.js with the right pages and sizes", async () => {
    const task = getDocument({ data: pdf.slice() });
    const doc = await task.promise;
    expect(doc.numPages).toBe(2);
    const p1 = (await doc.getPage(1)).getViewport({ scale: 1 });
    expect([p1.width, p1.height]).toEqual([300, 600.5]);
    const p2 = (await doc.getPage(2)).getViewport({ scale: 1 });
    expect([p2.width, p2.height]).toEqual([841.89, 631.42]);
    await task.destroy();
  });

  it("refuses an empty document", () => {
    expect(() => jpegPdf([])).toThrow();
  });
});

describe("fitPage", () => {
  it("gives the long side of A4 and keeps the shape", () => {
    expect(fitPage(1000, 2000)).toEqual({ pageWidth: 420.945, pageHeight: 841.89 });
    const wide = fitPage(4000, 3000);
    expect(wide.pageWidth).toBeCloseTo(841.89);
    expect(wide.pageHeight).toBeCloseTo(631.42, 1);
  });
});
