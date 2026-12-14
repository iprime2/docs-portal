// Pure helpers for the compress and convert tools. Safe for client code.
import { MAX_MERGE_BYTES, MAX_MERGE_PAGES } from "./merge";

export type ImageFormat = "image/jpeg" | "image/png" | "image/webp";

export const FORMATS: { value: ImageFormat; label: string; ext: string }[] = [
  { value: "image/jpeg", label: "JPG", ext: "jpg" },
  { value: "image/png", label: "PNG", ext: "png" },
  { value: "image/webp", label: "WebP", ext: "webp" },
];

/** "Under N" choices, for upload forms with a size limit. 0 means no limit. */
export const TARGETS = [0, 100, 200, 300, 500, 1000, 2000].map((kb) => kb * 1024);

/** iPhones refuse to draw a canvas above about 16.7 million pixels. */
export const MAX_PIXELS = 16_000_000;

/** Size that fits `maxSide` on the long side and MAX_PIXELS in area, never larger than the original. */
export function fitWithin(width: number, height: number, maxSide = 0): { width: number; height: number } {
  let scale = 1;
  if (maxSide > 0) scale = Math.min(scale, maxSide / Math.max(width, height));
  scale = Math.min(scale, Math.sqrt(MAX_PIXELS / (width * height)));
  return { width: Math.max(1, Math.floor(width * scale)), height: Math.max(1, Math.floor(height * scale)) };
}

export const MIN_QUALITY = 0.2;
export const MAX_QUALITY = 0.92;
const STEPS = 6;

/**
 * The highest JPEG/WebP quality whose output fits `target` bytes, by bisection (at most 8 encodes).
 * If even the lowest quality is too big, returns that smallest result with `fits: false`.
 */
export async function findQuality<T>(
  encode: (quality: number) => Promise<T>,
  size: (value: T) => number,
  target: number,
): Promise<{ value: T; quality: number; fits: boolean }> {
  const top = await encode(MAX_QUALITY);
  if (size(top) <= target) return { value: top, quality: MAX_QUALITY, fits: true };
  let lo = MIN_QUALITY;
  let hi = MAX_QUALITY;
  let best: { value: T; quality: number } | undefined;
  for (let i = 0; i < STEPS; i++) {
    const quality = (lo + hi) / 2;
    const value = await encode(quality);
    if (size(value) <= target) {
      best = { value, quality };
      lo = quality;
    } else hi = quality;
  }
  if (best) return { ...best, fits: true };
  const low = await encode(MIN_QUALITY);
  return { value: low, quality: MIN_QUALITY, fits: size(low) <= target };
}

/** "a/scan.final.PNG" + "small", "jpg" → "scan.final-small.jpg" */
export function outputName(source: string, suffix: string, ext: string): string {
  const name = source.slice(source.lastIndexOf("/") + 1);
  const dot = name.lastIndexOf(".");
  const stem = dot > 0 ? name.slice(0, dot) : name || "file";
  return `${stem}${suffix ? `-${suffix}` : ""}.${ext}`;
}

/** PDF quality levels: render scale (1 = 72 dpi) and JPEG quality. */
export const PDF_LEVELS = [
  { label: "High (150 dpi)", scale: 150 / 72, quality: 0.8 },
  { label: "Medium (110 dpi)", scale: 110 / 72, quality: 0.7 },
  { label: "Small (72 dpi)", scale: 1, quality: 0.6 },
];

/** "Remove password" draws each page at 150 dpi, JPEG 80% (the High level): small print stays readable. */
export const UNLOCK_LEVEL = PDF_LEVELS[0];

/** Every drawn page is held until the PDF is written, as in a merge, so the same limits apply. */
export function checkUnlock({ pages, bytes }: { pages: number; bytes: number }): void {
  if (bytes > MAX_MERGE_BYTES) throw new Error(`This PDF is over ${MAX_MERGE_BYTES / 1024 / 1024} MB, too much for this device.`);
  if (pages > MAX_MERGE_PAGES) throw new Error(`This PDF has ${pages} pages; up to ${MAX_MERGE_PAGES} can be unlocked at once.`);
}
