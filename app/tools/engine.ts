// Browser-only: canvas, image decoding and pdf.js. Documents never leave the device.
import { zipSync } from "fflate";
import { findQuality, fitWithin, MAX_QUALITY, type ImageFormat } from "@/lib/convert";
import { checkPageCount, mergeKind } from "@/lib/merge";
import { fitPage, jpegPdf, type JpegPage } from "@/lib/pdf-writer";
import { loadPdfjs } from "@/lib/pdfjs";

export type Progress = (done: number, total: number) => void;

export class Cancelled extends Error {}

const check = (signal?: AbortSignal) => {
  if (signal?.aborted) throw new Cancelled();
};

function canvasOf(width: number, height: number) {
  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new Error("This browser cannot draw images.");
  return { canvas, ctx };
}

function toBlob(canvas: HTMLCanvasElement, type: ImageFormat, quality?: number): Promise<Blob> {
  return new Promise((resolve, reject) =>
    canvas.toBlob((b) => (b ? resolve(b) : reject(new Error("Could not encode the image."))), type, quality),
  );
}

const bytesOf = async (blob: Blob) => new Uint8Array(await blob.arrayBuffer());

/** Decodes an image, applying its camera rotation. */
export async function decodeImage(blob: Blob): Promise<ImageBitmap> {
  try {
    return await createImageBitmap(blob, { imageOrientation: "from-image" });
  } catch {
    throw new Error("This browser cannot open this image (HEIC opens only in Safari).");
  }
}

/** Draws at the given size; JPEG gets a white background since it has no transparency. */
function draw(source: CanvasImageSource, width: number, height: number, format: ImageFormat) {
  const { canvas, ctx } = canvasOf(width, height);
  if (format === "image/jpeg") {
    ctx.fillStyle = "#fff";
    ctx.fillRect(0, 0, width, height);
  }
  ctx.drawImage(source, 0, 0, width, height);
  return canvas;
}

export type ImageResult = { blob: Blob; width: number; height: number; fits: boolean };

export async function convertImage(
  bitmap: ImageBitmap,
  opts: { format: ImageFormat; maxSide: number; quality: number; target: number },
): Promise<ImageResult> {
  const { width, height } = fitWithin(bitmap.width, bitmap.height, opts.maxSide);
  const canvas = draw(bitmap, width, height, opts.format);
  try {
    if (opts.target && opts.format !== "image/png") {
      const r = await findQuality((q) => toBlob(canvas, opts.format, q), (b) => b.size, opts.target);
      return { blob: r.value, width, height, fits: r.fits };
    }
    const blob = await toBlob(canvas, opts.format, opts.quality);
    return { blob, width, height, fits: !opts.target || blob.size <= opts.target };
  } finally {
    canvas.width = 0; // frees the canvas memory at once on iOS
  }
}

/** One PDF with one image per page, each page the image's shape at A4 size. */
export async function imagesToPdf(blobs: Blob[], quality: number, onProgress: Progress, signal?: AbortSignal) {
  const pages: JpegPage[] = [];
  for (const [i, blob] of blobs.entries()) {
    check(signal);
    pages.push(await imagePage(blob, quality));
    onProgress(i + 1, blobs.length);
  }
  return new Blob([jpegPdf(pages) as BlobPart], { type: "application/pdf" });
}

/** An image as one JPEG page, the image's shape at A4 size. */
async function imagePage(blob: Blob, quality: number): Promise<JpegPage> {
  const bitmap = await decodeImage(blob);
  const { width, height } = fitWithin(bitmap.width, bitmap.height, 3000);
  const canvas = draw(bitmap, width, height, "image/jpeg");
  bitmap.close();
  try {
    return { jpeg: await bytesOf(await toBlob(canvas, "image/jpeg", quality)), width, height, ...fitPage(width, height) };
  } finally {
    canvas.width = 0;
  }
}

async function openPdf(pdf: Blob) {
  const { getDocument } = await loadPdfjs();
  const task = getDocument({ data: await bytesOf(pdf) });
  try {
    return { task, doc: await task.promise };
  } catch {
    await task.destroy();
    throw new Error("This PDF could not be opened. It may be damaged or password-protected.");
  }
}

/** Renders every page to a high-quality JPEG ("master"), one page at a time to keep memory low. */
async function renderPages(
  pdf: Blob,
  scale: number,
  onProgress: Progress,
  signal?: AbortSignal,
  quality = MAX_QUALITY,
): Promise<JpegPage[]> {
  const { task, doc } = await openPdf(pdf);
  try {
    const pages: JpegPage[] = [];
    for (let n = 1; n <= doc.numPages; n++) {
      check(signal);
      const page = await doc.getPage(n);
      const base = page.getViewport({ scale: 1 });
      const size = fitWithin(base.width * scale, base.height * scale);
      const viewport = page.getViewport({ scale: size.width / base.width });
      const { canvas, ctx } = canvasOf(size.width, size.height);
      ctx.fillStyle = "#fff";
      ctx.fillRect(0, 0, size.width, size.height);
      await page.render({ canvas, canvasContext: ctx, viewport }).promise;
      const jpeg = await bytesOf(await toBlob(canvas, "image/jpeg", quality));
      pages.push({ jpeg, ...size, pageWidth: base.width, pageHeight: base.height });
      canvas.width = 0;
      page.cleanup();
      onProgress(n, doc.numPages);
    }
    return pages;
  } finally {
    await task.destroy();
  }
}

/** Re-encodes the master JPEGs at a lower quality. */
async function reencode(pages: JpegPage[], quality: number): Promise<JpegPage[]> {
  if (quality >= MAX_QUALITY) return pages;
  const out: JpegPage[] = [];
  for (const p of pages) {
    const bitmap = await createImageBitmap(new Blob([p.jpeg as BlobPart], { type: "image/jpeg" }));
    const canvas = draw(bitmap, p.width, p.height, "image/jpeg");
    bitmap.close();
    out.push({ ...p, jpeg: await bytesOf(await toBlob(canvas, "image/jpeg", quality)) });
    canvas.width = 0;
  }
  return out;
}

/** Compresses a PDF by turning each page into a JPEG. Text is no longer selectable afterwards. */
export async function compressPdf(
  pdf: Blob,
  opts: { scale: number; quality: number; target: number },
  onProgress: Progress,
  signal?: AbortSignal,
): Promise<{ blob: Blob; fits: boolean }> {
  const masters = await renderPages(pdf, opts.scale, onProgress, signal);
  const build = async (q: number) => jpegPdf(await reencode(masters, q));
  const result = opts.target
    ? await findQuality(build, (b) => b.length, opts.target)
    : { value: await build(opts.quality), fits: true };
  return { blob: new Blob([result.value as BlobPart], { type: "application/pdf" }), fits: result.fits };
}

/** Each page as a JPEG, in a zip ("page-01.jpg", ...). */
export async function pdfToImages(pdf: Blob, opts: { scale: number; quality: number }, onProgress: Progress, signal?: AbortSignal) {
  const pages = await reencode(await renderPages(pdf, opts.scale, onProgress, signal), opts.quality);
  const digits = String(pages.length).length;
  const files = Object.fromEntries(pages.map((p, i) => [`page-${String(i + 1).padStart(Math.max(2, digits), "0")}.jpg`, p.jpeg]));
  return new Blob([zipSync(files, { level: 0 }) as BlobPart], { type: "application/zip" });
}

/**
 * One PDF from PDFs and images, in the order given: each image is a page, each PDF adds its pages drawn as
 * JPEGs (text is no longer selectable). Page counts are checked first, so a big or unreadable file fails
 * before any drawing.
 */
export async function mergeToPdf(
  files: File[],
  opts: { scale: number; quality: number },
  onProgress: Progress,
  signal?: AbortSignal,
): Promise<Blob> {
  const named = async <T>(file: File, job: () => Promise<T>) => {
    try {
      return await job();
    } catch (err) {
      if (err instanceof Cancelled) throw err;
      throw new Error(`${file.name}: ${err instanceof Error ? err.message : "could not be read."}`);
    }
  };
  const counts: number[] = [];
  for (const file of files) {
    check(signal);
    if (mergeKind(file) !== "pdf") counts.push(1);
    else
      counts.push(
        await named(file, async () => {
          const { task, doc } = await openPdf(file);
          const n = doc.numPages;
          await task.destroy();
          return n;
        }),
      );
  }
  const total = counts.reduce((a, b) => a + b, 0);
  checkPageCount(total);

  const pages: JpegPage[] = [];
  for (const file of files) {
    check(signal);
    const done = pages.length;
    if (mergeKind(file) === "pdf") {
      pages.push(...(await named(file, () => renderPages(file, opts.scale, (n) => onProgress(done + n, total), signal, opts.quality))));
    } else {
      pages.push(await named(file, () => imagePage(file, opts.quality)));
      onProgress(pages.length, total);
    }
  }
  return new Blob([jpegPdf(pages) as BlobPart], { type: "application/pdf" });
}
