import { describe, expect, it } from "vitest";
import { checkUnlock, findQuality, fitWithin, MAX_PIXELS, MAX_QUALITY, MIN_QUALITY, outputName, UNLOCK_LEVEL } from "@/lib/convert";
import { MAX_MERGE_BYTES, MAX_MERGE_PAGES } from "@/lib/merge";

describe("fitWithin", () => {
  it("never enlarges", () => {
    expect(fitWithin(800, 600, 2000)).toEqual({ width: 800, height: 600 });
    expect(fitWithin(800, 600, 0)).toEqual({ width: 800, height: 600 });
  });

  it("fits the long side", () => {
    expect(fitWithin(4000, 3000, 2000)).toEqual({ width: 2000, height: 1500 });
    expect(fitWithin(3000, 4000, 1200)).toEqual({ width: 900, height: 1200 });
  });

  it("keeps the area within what phones can draw", () => {
    const { width, height } = fitWithin(8000, 6000);
    expect(width * height).toBeLessThanOrEqual(MAX_PIXELS);
    expect(width / height).toBeCloseTo(4 / 3, 2);
  });
});

describe("findQuality", () => {
  // made-up encoder: output size grows with quality
  const encodeFake = async (q: number) => Math.round(q * 1000);
  const size = (n: number) => n;

  it("keeps the best quality when it already fits", async () => {
    expect(await findQuality(encodeFake, size, 5000)).toEqual({ value: 920, quality: MAX_QUALITY, fits: true });
  });

  it("finds a quality under the target, close to it", async () => {
    const r = await findQuality(encodeFake, size, 500);
    expect(r.fits).toBe(true);
    expect(r.value).toBeLessThanOrEqual(500);
    expect(r.value).toBeGreaterThan(480);
  });

  it("returns the smallest result, marked as not fitting, when nothing fits", async () => {
    expect(await findQuality(encodeFake, size, 100)).toEqual({ value: 200, quality: MIN_QUALITY, fits: false });
  });

  it("encodes at most eight times", async () => {
    let calls = 0;
    await findQuality(async (q) => (calls++, q * 1000), size, 100);
    expect(calls).toBeLessThanOrEqual(8);
  });
});

describe("outputName", () => {
  it.each([
    ["a/scan.final.PNG", "small", "jpg", "scan.final-small.jpg"],
    ["form.pdf", "", "pdf", "form.pdf"],
    ["noext", "pages", "zip", "noext-pages.zip"],
    [".hidden", "x", "jpg", ".hidden-x.jpg"],
  ])("%s → %s", (source, suffix, ext, out) => expect(outputName(source, suffix, ext)).toBe(out));
});

describe("Remove password", () => {
  it("names the copy <name>-unlocked.pdf", () => {
    expect(outputName("papers/form.pdf", "unlocked", "pdf")).toBe("form-unlocked.pdf");
  });

  it("draws pages at 150 dpi, so small print stays readable", () => {
    expect(UNLOCK_LEVEL.scale * 72).toBeCloseTo(150);
    expect(UNLOCK_LEVEL.quality).toBeGreaterThanOrEqual(0.8);
  });

  it("refuses more pages than the merge tool takes, before any is drawn", () => {
    expect(() => checkUnlock({ pages: MAX_MERGE_PAGES, bytes: 1 })).not.toThrow();
    expect(() => checkUnlock({ pages: MAX_MERGE_PAGES + 1, bytes: 1 })).toThrow(
      `This PDF has ${MAX_MERGE_PAGES + 1} pages; up to ${MAX_MERGE_PAGES} can be unlocked at once.`,
    );
  });

  it("refuses a file larger than the merge tool takes", () => {
    expect(() => checkUnlock({ pages: 1, bytes: MAX_MERGE_BYTES })).not.toThrow();
    expect(() => checkUnlock({ pages: 1, bytes: MAX_MERGE_BYTES + 1 })).toThrow("This PDF is over 200 MB, too much for this device.");
  });
});
