// Browser-only. pdf.js itself is fetched on the first call, so pages that never call it do not carry it.
type PdfjsModule = typeof import("pdfjs-dist");
let pdfjs: Promise<PdfjsModule> | undefined;

/** Loads pdf.js once, with its worker from this site. */
export function loadPdfjs(): Promise<PdfjsModule> {
  pdfjs ??= import("pdfjs-dist").then((m) => {
    if (!m.GlobalWorkerOptions.workerPort) {
      m.GlobalWorkerOptions.workerPort = new Worker(new URL("pdfjs-dist/build/pdf.worker.min.mjs", import.meta.url), {
        type: "module",
      });
    }
    return m;
  });
  return pdfjs;
}
