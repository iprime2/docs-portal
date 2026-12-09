import { describe, expect, it } from "vitest";
import { MAX_THUMBS, THUMB_WIDTH, thumbCount, thumbScale } from "@/lib/thumbs";

describe("thumbScale", () => {
  it("draws the page at the thumbnail's width, times the screen's pixel ratio", () => {
    expect(thumbScale(600, 120, 1)).toBeCloseTo(0.2);
    expect(thumbScale(600, 120, 2)).toBeCloseTo(0.4);
    expect(thumbScale(595.28) * 595.28).toBeCloseTo(THUMB_WIDTH);
  });

  it("keeps the pixel ratio between 1 and 3", () => {
    expect(thumbScale(100, 100, 0)).toBe(1);
    expect(thumbScale(100, 100, 0.5)).toBe(1);
    expect(thumbScale(100, 100, 5)).toBe(3);
  });

  it("does not divide by a zero-width page", () => {
    expect(thumbScale(0)).toBe(1);
  });
});

describe("thumbCount", () => {
  it("caps the number of thumbnails", () => {
    expect(thumbCount(0)).toBe(0);
    expect(thumbCount(2)).toBe(2);
    expect(thumbCount(MAX_THUMBS + 50)).toBe(MAX_THUMBS);
  });
});
