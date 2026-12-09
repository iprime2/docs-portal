import { describe, expect, it } from "vitest";
import { clampView, FIT, MAX_SCALE, zoomAt } from "@/lib/zoom";

describe("image zoom", () => {
  it("keeps the point under the fingers still", () => {
    const v = zoomAt(FIT, 2, 50, -20, 400, 300);
    expect(v).toEqual({ scale: 2, x: -50, y: 20 });
    // the image point that was at (50, -20) is still there: x + scale * q, with q = 50 and -20
    expect(v.x + 2 * 50).toBe(50);
    expect(v.y + 2 * -20).toBe(-20);
  });

  it("stays between fit and the largest zoom", () => {
    expect(zoomAt(FIT, 0.3, 0, 0, 400, 300)).toEqual(FIT);
    expect(zoomAt(FIT, 99, 0, 0, 400, 300).scale).toBe(MAX_SCALE);
  });

  it("cannot be dragged past the image's edges", () => {
    expect(clampView({ scale: 2, x: 999, y: -999 }, 400, 300)).toEqual({ scale: 2, x: 200, y: -150 });
    expect(clampView({ scale: 1, x: 30, y: 30 }, 400, 300)).toEqual(FIT);
  });

  it("zooming back out to fit recentres the image", () => {
    const zoomed = zoomAt(FIT, 3, 100, 100, 400, 300);
    expect(zoomAt(zoomed, 1, 0, 0, 400, 300)).toEqual(FIT);
  });
});
