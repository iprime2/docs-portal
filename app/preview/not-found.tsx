/** Shown inside the preview layout when the page calls notFound(), so the bar (logo, back, no actions) stays. */
export default function PreviewNotFound() {
  return (
    <main className="mx-auto flex w-full max-w-5xl flex-1 flex-col px-3 py-4 sm:px-4 sm:py-6">
      <p role="status" className="rounded-xl border border-dashed px-4 py-12 text-center text-sm text-muted-foreground">
        This file is not in the library.
      </p>
    </main>
  );
}
