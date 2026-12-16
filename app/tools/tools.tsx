"use client";

import { useEffect, useRef, useState } from "react";
import { FORMATS, outputName, PDF_LEVELS, TARGETS, UNLOCK_LEVEL, type ImageFormat } from "@/lib/convert";
import { addToMerge, MAX_MERGE_PAGES, MERGE_NAME, move } from "@/lib/merge";
import { previewKind } from "@/lib/filetypes";
import { pref, setPref } from "@/lib/prefs";
import { downloadHref } from "@/lib/links";
import { formatSize } from "@/lib/tree";
import { FileBadge } from "../file-badge";
import { ArrowDown, ArrowUp, FilePlus, Upload, X } from "lucide-react";
import { buttonVariants } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { cn } from "@/lib/utils";
import {
  Cancelled,
  compressPdf,
  convertImage,
  decodeImage,
  imagesToPdf,
  mergeToPdf,
  pdfToImages,
  unlockPdf,
  type AskPassword,
  type Progress,
} from "./engine";

type Kind = "pdf" | "image";
type Source = { name: string; kind: Kind; blobs: Blob[] };
/** `from`: the size of what was put in, when it is not the source's (a merge). */
type Result = { url: string; name: string; size: number; note?: string; from?: number };
type Busy = { label: string; done: number; total: number };
type Asking = { wrong: boolean; name?: string };

const MAX_SIDES = [0, 3000, 2000, 1600, 1200, 800];
const QUALITIES = Array.from({ length: 14 }, (_, i) => (30 + 5 * i) / 100); // the slider's 0.3 to 0.95
const LEVELS = PDF_LEVELS.map((_, i) => i);

/** An option that starts at this browser's last choice (lib/prefs.ts), if it is still one of `allowed`. */
function useRemembered<T extends string | number>(name: string, allowed: readonly T[], fallback: T) {
  const [value, setValue] = useState(() => pref(`tools.${name}`, allowed, fallback));
  const remember = (v: T) => {
    setValue(v);
    setPref(`tools.${name}`, v);
  };
  return [value, remember] as const;
}
const card = "rounded-xl border bg-card text-card-foreground shadow-xs";
const field =
  "h-11 rounded-md border border-input bg-transparent px-3 text-sm shadow-xs outline-none focus-visible:border-ring focus-visible:ring-[3px] focus-visible:ring-ring/50 dark:bg-input/30";
const button = cn(buttonVariants(), "px-5");
const secondary = cn(buttonVariants({ variant: "outline" }), "px-5");
const option = "flex min-h-14 items-center justify-between gap-3 px-4 py-2 text-sm font-medium";

/**
 * Compress and convert, all in the browser. Source: a file of the repository (`path`) or of the device.
 * `unlock` starts "Remove password" as soon as the file is loaded.
 */
export function Tools({ path, unlock = false }: { path?: string; unlock?: boolean }) {
  const [source, setSource] = useState<Source | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState<Busy | null>(null);
  const [result, setResult] = useState<Result | null>(null);
  const controller = useRef<AbortController | null>(null);
  const input = useRef<HTMLInputElement>(null);
  // A job waiting for a PDF's password. The password itself is never kept in state.
  const [asking, setAsking] = useState<Asking | null>(null);
  const answer = useRef<((password: string | null) => void) | null>(null);

  function reply(password: string | null) {
    const resolve = answer.current;
    answer.current = null;
    setAsking(null);
    resolve?.(password);
  }

  // Leaving (or closing the dialog) stops the job, and with it any question for a password.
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

  async function run(
    label: string,
    job: (progress: Progress, signal: AbortSignal, ask: AskPassword) => Promise<Omit<Result, "url"> & { blob: Blob }>,
  ) {
    const ctrl = new AbortController();
    controller.current = ctrl;
    setResult(null);
    setError(null);
    setBusy({ label, done: 0, total: 0 });
    // Cancel, on the progress bar or by leaving, also answers a question that is open or still to come.
    ctrl.signal.addEventListener("abort", () => reply(null), { once: true });
    const ask: AskPassword = (wrong, name) =>
      ctrl.signal.aborted
        ? Promise.resolve(null)
        : new Promise((resolve) => {
            answer.current = resolve;
            setAsking({ wrong, name });
          });
    try {
      const { blob, ...rest } = await job((done, total) => setBusy({ label, done, total }), ctrl.signal, ask);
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

  const sourceSize = source?.blobs.reduce((s, b) => s + b.size, 0) ?? 0;
  const originalSize = result?.from ?? sourceSize;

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
            <span className="block text-xs text-muted-foreground">{formatSize(sourceSize)}</span>
          </span>
        </div>
      )}
      {source?.kind === "image" && <ImageTools source={source} disabled={!!busy} run={run} />}
      {source?.kind === "pdf" && <PdfTools source={source} disabled={!!busy} run={run} unlock={unlock} />}
      {!path && <MergeTool disabled={!!busy} run={run} />}
      {asking && <PasswordPrompt {...asking} onAnswer={reply} />}
      {busy && !asking && (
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

type Run = (
  label: string,
  job: (progress: Progress, signal: AbortSignal, ask: AskPassword) => Promise<{ blob: Blob; name: string; size: number; note?: string; from?: number }>,
) => void;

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
  const [format, setFormat] = useRemembered<ImageFormat>("format", FORMATS.map((f) => f.value), "image/jpeg");
  const [maxSide, setMaxSide] = useRemembered("maxSide", MAX_SIDES, 2000);
  const [quality, setQuality] = useRemembered("quality", QUALITIES, 0.8);
  const [target, setTarget] = useRemembered("imageTarget", TARGETS, 0);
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
          <input type="range" min={0.3} max={0.95} step={0.05} value={quality} onChange={(e) => setQuality(Math.round(Number(e.target.value) * 100) / 100)} className="w-40 accent-primary" />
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

function PdfTools({ source, disabled, run, unlock }: { source: Source; disabled: boolean; run: Run; unlock: boolean }) {
  const [level, setLevel] = useRemembered("pdfLevel", LEVELS, 1);
  const [target, setTarget] = useRemembered("pdfTarget", TARGETS, 0);
  const { scale, quality } = PDF_LEVELS[level];

  const compress = () =>
    run("Compressing", async (progress, signal, ask) => {
      const r = await compressPdf(source.blobs[0], { scale, quality, target }, progress, signal, ask);
      return { blob: r.blob, size: r.blob.size, name: outputName(source.name, "small", "pdf"), note: r.fits ? undefined : overNote(target) };
    });
  const toImages = () =>
    run("Converting pages", async (progress, signal, ask) => {
      const blob = await pdfToImages(source.blobs[0], { scale, quality }, progress, signal, ask);
      return { blob, size: blob.size, name: outputName(source.name, "pages", "zip") };
    });
  const removePassword = () =>
    run("Removing password", async (progress, signal, ask) => {
      const blob = await unlockPdf(source.blobs[0], ask, progress, signal);
      return { blob, size: blob.size, name: outputName(source.name, "unlocked", "pdf") };
    });

  // Opened from a locked PDF's preview: start at once (once, also under React's double effects in development).
  const started = useRef(false);
  useEffect(() => {
    if (!unlock || started.current) return;
    started.current = true;
    queueMicrotask(removePassword);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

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
      <section aria-labelledby="unlock-title" className={cn(card, "space-y-3 px-4 py-4")}>
        <div>
          <h2 id="unlock-title" className="font-medium">
            Remove password
          </h2>
          <p className="text-sm text-muted-foreground">
            Type it once to save a copy that opens without one. The copy is pages as images ({Math.round(UNLOCK_LEVEL.scale * 72)} dpi): text
            won&apos;t be selectable.
          </p>
        </div>
        <button type="button" onClick={removePassword} className={secondary}>
          Remove password
        </button>
      </section>
    </fieldset>
  );
}

type Listed = { id: number; file: File };
let nextId = 0;
const iconButton = buttonVariants({ variant: "ghost", size: "icon" });

/** Merge PDFs and images, in an order the user sets, into one PDF. */
function MergeTool({ disabled, run }: { disabled: boolean; run: Run }) {
  const [files, setList] = useState<Listed[]>([]);
  const [error, setError] = useState<string | null>(null);
  const picker = useRef<HTMLInputElement>(null);
  // The list as last set: a pick can arrive twice (the change event and the check after loading) before React renders.
  const latest = useRef(files);
  const setFiles = (next: Listed[]) => setList((latest.current = next));
  const { scale, quality } = PDF_LEVELS[0];

  function add(picked: File[]) {
    const prev = latest.current;
    const fresh = picked.filter((f) => !prev.some((l) => l.file === f));
    if (picker.current) picker.current.value = "";
    if (!fresh.length) return;
    const r = addToMerge(prev.map((l) => l.file), fresh);
    setFiles([...prev, ...r.list.slice(prev.length).map((file) => ({ id: nextId++, file }))]);
    setError(r.error);
  }

  // As above: files picked before the page finished loading fire no change event.
  useEffect(() => {
    const picked = Array.from(picker.current?.files ?? []);
    if (picked.length) queueMicrotask(() => add(picked));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  const merge = () =>
    run("Merging", async (progress, signal, ask) => {
      const list = files.map((l) => l.file);
      const blob = await mergeToPdf(list, { scale, quality }, progress, signal, ask);
      return { blob, size: blob.size, name: MERGE_NAME, from: list.reduce((s, f) => s + f.size, 0) };
    });

  return (
    <section aria-labelledby="merge-title" className={cn(card, "space-y-3 px-4 py-4")}>
      <div>
        <h2 id="merge-title" className="font-medium">
          Merge into one PDF
        </h2>
        <p className="text-sm text-muted-foreground">
          PDFs and images, in the order you set, up to {MAX_MERGE_PAGES} pages. PDF pages become images; text won&apos;t be selectable.
        </p>
      </div>
      <fieldset disabled={disabled} className="space-y-3">
        {files.length > 0 && (
          <ol aria-label="Files to merge" className="divide-y rounded-md border">
            {files.map((l, i) => (
              <li key={l.id} className="flex items-center gap-2 py-1 pr-1 pl-3">
                <FileBadge name={l.file.name} />
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-sm font-medium">{l.file.name}</span>
                  <span className="block text-xs text-muted-foreground">{formatSize(l.file.size)}</span>
                </span>
                <button type="button" aria-label={`Move ${l.file.name} up`} disabled={i === 0} onClick={() => setFiles(move(files, i, i - 1))} className={iconButton}>
                  <ArrowUp />
                </button>
                <button
                  type="button"
                  aria-label={`Move ${l.file.name} down`}
                  disabled={i === files.length - 1}
                  onClick={() => setFiles(move(files, i, i + 1))}
                  className={iconButton}
                >
                  <ArrowDown />
                </button>
                <button type="button" aria-label={`Remove ${l.file.name}`} onClick={() => setFiles(files.filter((f) => f.id !== l.id))} className={iconButton}>
                  <X />
                </button>
              </li>
            ))}
          </ol>
        )}
        {error && <p className="text-sm text-destructive">{error}</p>}
        <div className="flex flex-wrap gap-2">
          <label className={cn(secondary, "cursor-pointer has-[:focus-visible]:ring-[3px] has-[:focus-visible]:ring-ring/50")}>
            <FilePlus />
            {files.length ? "Add more files" : "Add files"}
            <input
              type="file"
              accept="application/pdf,image/*"
              multiple
              aria-label="Add files to merge"
              ref={picker}
              onChange={(e) => add(Array.from(e.target.files ?? []))}
              className="sr-only"
            />
          </label>
          <button type="button" onClick={merge} disabled={files.length < 2} className={button}>
            Merge {files.length > 1 ? `${files.length} files` : "files"}
          </button>
        </div>
      </fieldset>
    </section>
  );
}

/**
 * Asks for a locked PDF's password. The field is uncontrolled and emptied on each answer, so the password
 * stays out of React state; autocomplete is off so the browser does not offer to save it for this site.
 */
function PasswordPrompt({ wrong, name, onAnswer }: Asking & { onAnswer: (password: string | null) => void }) {
  return (
    <form
      aria-labelledby="password-title"
      className={cn(card, "space-y-3 px-4 py-4")}
      onSubmit={(e) => {
        e.preventDefault();
        const form = e.currentTarget;
        const password = (form.elements.namedItem("password") as HTMLInputElement).value;
        form.reset();
        onAnswer(password);
      }}
    >
      <h2 id="password-title" className="font-medium">
        {name ? `${name} needs a password` : "This PDF needs a password"}
      </h2>
      <label className="flex flex-col gap-1.5 text-sm font-medium">
        Password
        <input name="password" type="password" autoComplete="off" required autoFocus className={cn(field, "w-full")} />
      </label>
      {wrong && (
        <p role="alert" className="text-sm text-destructive">
          That password didn&apos;t open it. Try again.
        </p>
      )}
      <p className="text-xs text-muted-foreground">Used on this device to open the file, then forgotten. Never saved or sent.</p>
      <div className="flex flex-wrap gap-2">
        <button type="submit" className={button}>
          Open
        </button>
        <button type="button" onClick={() => onAnswer(null)} className={secondary}>
          Cancel
        </button>
      </div>
    </form>
  );
}
