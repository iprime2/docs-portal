/** Rows as a table, the first as a header that stays on top while scrolling; scrolls sideways on phones. */
export function TableView({ rows, caption, more }: { rows: string[][]; caption?: string; more?: boolean }) {
  const [head, ...body] = rows;
  const width = Math.max(0, ...rows.map((r) => r.length));
  const cells = (row: string[]) => Array.from({ length: width }, (_, i) => row[i] ?? "");
  return (
    <section className="flex min-h-0 flex-col">
      {caption && <h2 className="mb-2 text-sm font-semibold">{caption}</h2>}
      {rows.length === 0 ? (
        <p className="rounded-xl border border-dashed px-4 py-8 text-center text-sm text-muted-foreground">Empty</p>
      ) : (
        <div className="max-h-[75dvh] overflow-auto rounded-xl border bg-card shadow-xs">
          <table className="w-max min-w-full border-collapse text-sm">
            <thead className="sticky top-0 bg-muted">
              <tr>
                {cells(head).map((c, i) => (
                  <th key={i} className="border-b px-3 py-2 text-left font-semibold whitespace-pre-wrap">
                    {c}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {body.map((row, i) => (
                <tr key={i} className="border-b last:border-0">
                  {cells(row).map((c, j) => (
                    <td key={j} className="max-w-[40ch] px-3 py-1.5 align-top whitespace-pre-wrap">
                      {c}
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      {more && <p className="mt-2 text-sm text-muted-foreground">Only the first {rows.length.toLocaleString("en")} rows are shown. Download for the rest.</p>}
    </section>
  );
}
