"use client";

import { useEffect, useRef, useState, type RefObject } from "react";
import type { PDFDocumentProxy, RenderTask } from "pdfjs-dist";
import { Maximize2 } from "lucide-react";
import { buttonVariants } from "@/components/ui/button";
import { loadPdfjs } from "@/lib/pdfjs";
import { MAX_THUMBS, THUMB_WIDTH, thumbCount, thumbScale } from "@/lib/thumbs";
import { ToolsDialog } from "./tools-dialog";

/** The browser's own PDF viewer, with a strip of page thumbnails drawn by pdf.js to jump to a page. */
export function PdfView({ path, url, blob }: { path: string; url: string; blob: Blob }) {
  const [page, setPage] = useState(1);
  return (
    <>
      {/* "#page=N" opens Chromium's viewer at that page; some mobile browsers ignore it and stay on the first page.
          A new frame per pick, since changing only the hash of a loaded PDF does not move the viewer. */}
      <iframe
        key={page}
        src={page > 1 ? `${url}#page=${page}` : url}
        title="PDF preview"
        className="min-h-[72dvh] w-full flex-1 rounded-xl border bg-white shadow-xs"
      />
      <PageStrip path={path} blob={blob} current={page} onPick={setPage} />
      <a href={url} target="_blank" rel="noopener" className={buttonVariants({ variant: "outline", className: "mt-3 self-start" })}>
        <Maximize2 />
        Open full screen
      </a>
    </>
  );
}

type Doc = { pdf: PDFDocumentProxy; ratio: number };

function PageStrip({ path, blob, current, onPick }: { path: string; blob: Blob; current: number; onPick: (n: number) => void }) {
  const [doc, setDoc] = useState<Doc | null>(null);
  const [locked, setLocked] = useState(false);
  const strip = useRef<HTMLUListElement>(null);
  // One page is drawn at a time, so a long document does not flood the worker.
  const queue = useRef<Promise<void>>(Promise.resolve());

  useEffect(() => {
    let cancelled = false;
    let destroy: (() => Promise<void>) | undefined;
    (async () => {
      const data = new Uint8Array(await blob.arrayBuffer());
      const { getDocument } = await loadPdfjs();
      if (cancelled) return;
      const task = getDocument({ data });
      destroy = () => task.destroy();
      const pdf = await task.promise;
      const first = (await pdf.getPage(1)).getViewport({ scale: 1 });
      if (!cancelled) setDoc({ pdf, ratio: first.height / first.width });
    })().catch((err: unknown) => {
      // no strip; the frame shows what the browser can (its own viewer asks for a password)
      if (!cancelled && err instanceof Error && err.name === "PasswordException") setLocked(true);
    });
    return () => {
      cancelled = true;
      void destroy?.();
    };
  }, [blob]);

  if (locked) {
    return (
      <div className="mt-3 flex flex-wrap items-center gap-3 text-sm text-muted-foreground">
        <p>This PDF is password-protected, so it has no page thumbnails here.</p>
        <ToolsDialog path={path} unlock />
      </div>
    );
  }
  if (!doc || doc.pdf.numPages < 2) return null;
  const count = thumbCount(doc.pdf.numPages);
  return (
    <nav aria-label="Pages" className="mt-3">
      <ul ref={strip} className="flex gap-2 overflow-x-auto pb-2">
        {Array.from({ length: count }, (_, i) => (
          <li key={i} className="shrink-0">
            <Thumb doc={doc} n={i + 1} current={current === i + 1} onPick={onPick} strip={strip} queue={queue} />
          </li>
        ))}
      </ul>
      {doc.pdf.numPages > MAX_THUMBS && (
        <p className="text-sm text-muted-foreground">Only the first {MAX_THUMBS} pages have thumbnails. The preview has them all.</p>
      )}
    </nav>
  );
}

function Thumb(props: {
  doc: Doc;
  n: number;
  current: boolean;
  onPick: (n: number) => void;
  strip: RefObject<HTMLUListElement | null>;
  queue: RefObject<Promise<void>>;
}) {
  const { doc, n, current, onPick, strip, queue } = props;
  const canvasRef = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    const canvas = canvasRef.current!;
    let stopped = false;
    let task: RenderTask | undefined;
    // Drawn when it scrolls near the strip's visible part.
    const io = new IntersectionObserver(
      (entries) => {
        if (!entries.some((e) => e.isIntersecting)) return;
        io.disconnect();
        queue.current = queue.current
          .then(async () => {
            if (stopped) return;
            const page = await doc.pdf.getPage(n);
            const scale = thumbScale(page.getViewport({ scale: 1 }).width, THUMB_WIDTH, window.devicePixelRatio);
            const viewport = page.getViewport({ scale });
            const ctx = canvas.getContext("2d");
            if (stopped || !ctx) return;
            canvas.width = Math.round(viewport.width);
            canvas.height = Math.round(viewport.height);
            ctx.fillStyle = "#fff";
            ctx.fillRect(0, 0, canvas.width, canvas.height);
            task = page.render({ canvas, canvasContext: ctx, viewport });
            await task.promise;
            page.cleanup();
          })
          .catch(() => {}); // a page that cannot be drawn stays blank
      },
      { root: strip.current, rootMargin: "0px 240px" },
    );
    io.observe(canvas);
    return () => {
      stopped = true;
      io.disconnect();
      task?.cancel();
      canvas.width = 0; // frees the canvas memory at once on iOS
    };
  }, [doc, n, strip, queue]);

  return (
    <button
      type="button"
      aria-label={`Page ${n}`}
      aria-current={current ? "page" : undefined}
      onClick={() => onPick(n)}
      className="group flex min-h-11 min-w-11 flex-col items-center gap-1 rounded-md p-1 text-xs text-muted-foreground hover:bg-accent aria-[current=page]:text-foreground"
    >
      <canvas
        ref={canvasRef}
        width={THUMB_WIDTH}
        height={Math.round(THUMB_WIDTH * doc.ratio)}
        style={{ width: THUMB_WIDTH }}
        className="h-auto rounded-sm border bg-white group-aria-[current=page]:ring-2 group-aria-[current=page]:ring-brand"
      />
      <span aria-hidden="true">{n}</span>
    </button>
  );
}
