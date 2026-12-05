"use client";

import { useEffect, useRef, useState } from "react";
import { FORMATS, outputName, PDF_LEVELS, TARGETS, type ImageFormat } from "@/lib/convert";
import { previewKind } from "@/lib/filetypes";
import { downloadHref } from "@/lib/links";
import { formatSize } from "@/lib/tree";
import { FileBadge } from "../file-badge";
import { Upload } from "lucide-react";
import { buttonVariants } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { cn } from "@/lib/utils";
import { Cancelled, compressPdf, convertImage, decodeImage, imagesToPdf, pdfToImages, type Progress } from "./engine";

type Kind = "pdf" | "image";
type Source = { name: string; kind: Kind; blobs: Blob[] };
type Result = { url: string; name: string; size: number; note?: string };
type Busy = { label: string; done: number; total: number };

const MAX_SIDES = [0, 3000, 2000, 1600, 1200, 800];
const card = "rounded-xl border bg-card text-card-foreground shadow-xs";
const field =
  "h-11 rounded-md border border-input bg-transparent px-3 text-sm shadow-xs outline-none focus-visible:border-ring focus-visible:ring-[3px] focus-visible:ring-ring/50 dark:bg-input/30";
const button = cn(buttonVariants(), "px-5");
const secondary = cn(buttonVariants({ variant: "outline" }), "px-5");
const option = "flex min-h-14 items-center justify-between gap-3 px-4 py-2 text-sm font-medium";

/** Compress and convert, all in the browser. Source: a file of the repository (`path`) or of the device. */
export function Tools({ path }: { path?: string }) {
  const [source, setSource] = useState<Source | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState<Busy | null>(null);
  const [result, setResult] = useState<Result | null>(null);
  const controller = useRef<AbortController | null>(null);
  const input = useRef<HTMLInputElement>(null);

  useEffect(() => () => controller.current?.abort(), []);
  useEffect(() => () => void (result && URL.revokeObjectURL(result.url)), [result]);

  useEffect(() => {
    if (!path) return;
    const kind = previewKind(path);
    if (kind !== "pdf" && kind !== "image") return;
    const ctrl = new AbortController();
    fetch(downloadHref(path), { signal: ctrl.signal })
      .then(async (res) => {
        if (res.status === 401) throw new Error("Your session ended. Reload the page to sign in again.");
        if (!res.ok) throw new Error(res.status === 404 ? "This file is no longer in the repository." : "Could not load the file.");
        setSource({ name: path, kind, blobs: [await res.blob()] });
      })
      .catch((err: unknown) => {
        if (!ctrl.signal.aborted) setError(err instanceof Error && !(err instanceof TypeError) ? err.message : "Could not load the file.");
      });
    return () => ctrl.abort();
  }, [path]);

  function pickFiles(files: FileList | null) {
    setResult(null);
    setError(null);
    const list = Array.from(files ?? []);
    const pdf = list.find((f) => f.type === "application/pdf");
    if (pdf) return setSource({ name: pdf.name, kind: "pdf", blobs: [pdf] });
    const images = list.filter((f) => f.type.startsWith("image/"));
    if (images.length) return setSource({ name: images[0].name, kind: "image", blobs: images });
    if (list.length) setError("Choose a PDF or images.");
  }

  async function run(label: string, job: (progress: Progress, signal: AbortSignal) => Promise<Omit<Result, "url"> & { blob: Blob }>) {
    const ctrl = new AbortController();
    controller.current = ctrl;
    setResult(null);
    setError(null);
    setBusy({ label, done: 0, total: 0 });
    try {
      const { blob, ...rest } = await job((done, total) => setBusy({ label, done, total }), ctrl.signal);
      if (!ctrl.signal.aborted) setResult({ ...rest, url: URL.createObjectURL(blob) });
    } catch (err) {
      if (!(err instanceof Cancelled) && !ctrl.signal.aborted) setError(err instanceof Error ? err.message : "Something went wrong.");
    } finally {
      setBusy(null);
    }
  }

  // Files picked before the page finished loading fire no change event: take them up once it has.
  useEffect(() => {
    const files = input.current?.files;
    if (files?.length) queueMicrotask(() => pickFiles(files));
  }, []);

  const originalSize = source?.blobs.reduce((s, b) => s + b.size, 0) ?? 0;

  return (
    <div className="space-y-4">
      {!path && (
        <label className="flex cursor-pointer flex-col items-center gap-2 rounded-xl border-2 border-dashed bg-card px-4 py-10 text-center transition-colors hover:bg-accent/50 has-[:focus-visible]:ring-[3px] has-[:focus-visible]:ring-ring/50">
          <span className="mb-1 flex size-12 items-center justify-center rounded-full bg-brand-soft text-brand">
            <Upload />
          </span>
          <span className="font-medium">{source ? "Choose other files" : "Choose files from this device"}</span>
          <span className="text-sm text-muted-foreground">A PDF, or one or more images. Nothing is uploaded.</span>
          <input ref={input} type="file" accept="application/pdf,image/*" multiple onChange={(e) => pickFiles(e.target.files)} className="sr-only" />
        </label>
      )}
      {path && !source && !error && <Skeleton aria-busy="true" aria-label="Loading file" className="h-16 rounded-xl" />}
      {path && previewKind(path) !== "pdf" && previewKind(path) !== "image" && (
        <p className={cn(card, "px-4 py-6 text-center text-sm text-muted-foreground")}>Only PDFs and images can be compressed or converted.</p>
      )}
      {source && (
        <div className={cn(card, "flex items-center gap-3 px-4 py-3")}>
          <FileBadge name={source.name} />
          <span className="min-w-0 flex-1">
            <span className="block truncate text-sm font-medium">
              {source.blobs.length > 1 ? `${source.blobs.length} images` : source.name.slice(source.name.lastIndexOf("/") + 1)}
            </span>
            <span className="block text-xs text-muted-foreground">{formatSize(originalSize)}</span>
          </span>
        </div>
      )}
      {source?.kind === "image" && <ImageTools source={source} disabled={!!busy} run={run} />}
      {source?.kind === "pdf" && <PdfTools source={source} disabled={!!busy} run={run} />}
      {busy && (
        <div className={cn(card, "flex items-center gap-3 px-4 py-3 text-sm")} role="status">
          <span className="shrink-0 font-medium">{busy.label}</span>
          <progress value={busy.done} max={busy.total || undefined} className="h-1.5 flex-1 accent-primary" />
          <button type="button" onClick={() => controller.current?.abort()} className={buttonVariants({ variant: "outline" })}>
            Cancel
          </button>
        </div>
      )}
      {error && (
        <p role="status" className="rounded-xl border border-destructive/40 bg-destructive/5 px-4 py-3 text-sm text-destructive">
          {error}
        </p>
      )}
      {result && (
        <div className={cn(card, "space-y-3 px-4 py-4")} role="status">
          <p>
            {formatSize(originalSize)} → <strong>{formatSize(result.size)}</strong>
            {originalSize > 0 && ` (${Math.round((result.size / originalSize - 1) * 100)}%)`}
          </p>
          {result.note && <p className="text-sm text-muted-foreground">{result.note}</p>}
          <a href={result.url} download={result.name} className={`${button} w-full`}>
            Save {result.name}
          </a>
          <p className="text-xs text-muted-foreground">Made on this device. Nothing is uploaded or changed in the repository.</p>
        </div>
      )}
    </div>
  );
}

type Run = (label: string, job: (progress: Progress, signal: AbortSignal) => Promise<{ blob: Blob; name: string; size: number; note?: string }>) => void;

function TargetSelect({ value, onChange }: { value: number; onChange: (v: number) => void }) {
  return (
    <label className={option}>
      <span>Size limit</span>
      <select value={value} onChange={(e) => onChange(Number(e.target.value))} className={field}>
        {TARGETS.map((t) => (
          <option key={t} value={t}>
            {t ? `Under ${formatSize(t)}` : "None"}
          </option>
        ))}
      </select>
    </label>
  );
}

const overNote = (target: number) =>
  `Could not get under ${formatSize(target)} at this size: this is the smallest. Try a smaller size or level.`;

function ImageTools({ source, disabled, run }: { source: Source; disabled: boolean; run: Run }) {
  const [format, setFormat] = useState<ImageFormat>("image/jpeg");
  const [maxSide, setMaxSide] = useState(2000);
  const [quality, setQuality] = useState(0.8);
  const [target, setTarget] = useState(0);
  const lossy = format !== "image/png";
  const ext = FORMATS.find((f) => f.value === format)!.ext;

  const convert = () =>
    run("Converting", async () => {
      const bitmap = await decodeImage(source.blobs[0]);
      try {
        const r = await convertImage(bitmap, { format, maxSide, quality, target: lossy ? target : 0 });
        return {
          blob: r.blob,
          size: r.blob.size,
          name: outputName(source.name, "small", ext),
          note: `${r.width} × ${r.height} px.${r.fits ? "" : ` ${overNote(target)}`}`,
        };
      } finally {
        bitmap.close();
      }
    });
  const toPdf = () =>
    run("Making PDF", async (progress, signal) => {
      const blob = await imagesToPdf(source.blobs, quality, progress, signal);
      return { blob, size: blob.size, name: outputName(source.name, "", "pdf") };
    });

  return (
    <fieldset disabled={disabled} className="space-y-4">
      <div className={cn(card, "divide-y")}>
      <label className={option}>
        <span>Format</span>
        <select value={format} onChange={(e) => setFormat(e.target.value as ImageFormat)} className={field}>
          {FORMATS.map((f) => (
            <option key={f.value} value={f.value}>
              {f.label}
            </option>
          ))}
        </select>
      </label>
      <label className={option}>
        <span>Longest side</span>
        <select value={maxSide} onChange={(e) => setMaxSide(Number(e.target.value))} className={field}>
          {MAX_SIDES.map((s) => (
            <option key={s} value={s}>
              {s ? `${s} px` : "Original"}
            </option>
          ))}
        </select>
      </label>
      {lossy && <TargetSelect value={target} onChange={setTarget} />}
      {lossy && !target && (
        <label className={option}>
          <span>Quality {Math.round(quality * 100)}%</span>
          <input type="range" min={0.3} max={0.95} step={0.05} value={quality} onChange={(e) => setQuality(Number(e.target.value))} className="w-40 accent-primary" />
        </label>
      )}
      </div>
      <div className="flex flex-wrap gap-2">
        {source.blobs.length === 1 && (
          <button type="button" onClick={convert} className={button}>
            Convert image
          </button>
        )}
        <button type="button" onClick={toPdf} className={source.blobs.length === 1 ? secondary : button}>
          Make PDF{source.blobs.length > 1 ? ` of ${source.blobs.length} images` : ""}
        </button>
      </div>
    </fieldset>
  );
}

function PdfTools({ source, disabled, run }: { source: Source; disabled: boolean; run: Run }) {
  const [level, setLevel] = useState(1);
  const [target, setTarget] = useState(0);
  const { scale, quality } = PDF_LEVELS[level];

  const compress = () =>
    run("Compressing", async (progress, signal) => {
      const r = await compressPdf(source.blobs[0], { scale, quality, target }, progress, signal);
      return { blob: r.blob, size: r.blob.size, name: outputName(source.name, "small", "pdf"), note: r.fits ? undefined : overNote(target) };
    });
  const toImages = () =>
    run("Converting pages", async (progress, signal) => {
      const blob = await pdfToImages(source.blobs[0], { scale, quality }, progress, signal);
      return { blob, size: blob.size, name: outputName(source.name, "pages", "zip") };
    });

  return (
    <fieldset disabled={disabled} className="space-y-4">
      <div className={cn(card, "divide-y")}>
      <label className={option}>
        <span>Level</span>
        <select value={level} onChange={(e) => setLevel(Number(e.target.value))} className={field}>
          {PDF_LEVELS.map((l, i) => (
            <option key={l.label} value={i}>
              {l.label}
            </option>
          ))}
        </select>
      </label>
      <TargetSelect value={target} onChange={setTarget} />
      </div>
      <p className="px-1 text-sm text-muted-foreground">Compressing turns each page into an image: text can no longer be selected or searched.</p>
      <div className="flex flex-wrap gap-2">
        <button type="button" onClick={compress} className={button}>
          Compress PDF
        </button>
        <button type="button" onClick={toImages} className={secondary}>
          Pages to JPG (zip)
        </button>
      </div>
    </fieldset>
  );
}
