/** CSS width of a page thumbnail in the PDF preview. */
export const THUMB_WIDTH = 120;
/** Thumbnails stop here; the browser's own viewer still has every page. */
export const MAX_THUMBS = 200;

/** pdf.js scale that draws a page `pageWidth` points wide at `cssWidth` CSS pixels, sharp on this screen (ratio 1 to 3). */
export function thumbScale(pageWidth: number, cssWidth = THUMB_WIDTH, pixelRatio = 1): number {
  const ratio = Math.min(Math.max(pixelRatio || 1, 1), 3);
  return pageWidth > 0 ? (cssWidth * ratio) / pageWidth : 1;
}

/** How many thumbnails to show for a document of `pages` pages. */
export const thumbCount = (pages: number) => Math.max(0, Math.min(pages, MAX_THUMBS));
