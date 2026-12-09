import type { DocBlock } from "./office";
import { PROSE } from "./markdown-view";

/** A Word document's text as React elements: headings, list items, bold and italic, tables. No HTML. */
export function DocxView({ blocks }: { blocks: DocBlock[] }) {
  return <div className={`${PROSE} whitespace-pre-wrap`}>{render(blocks)}</div>;
}

const HEADINGS = ["h1", "h2", "h3", "h4", "h5", "h6"] as const;

function render(blocks: DocBlock[]) {
  return blocks.map((b, i) => {
    if (b.type === "table") {
      return (
        <div key={i} className="overflow-x-auto">
          <table>
            <tbody>
              {b.rows.map((row, j) => (
                <tr key={j}>
                  {row.map((cell, k) => (
                    <td key={k} className="align-top [&_p]:my-0!">
                      {render(cell)}
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      );
    }
    const runs = b.runs.map((r, j) => {
      const text = r.bold ? <strong>{r.text}</strong> : r.text;
      return <span key={j}>{r.italic ? <em>{text}</em> : text}</span>;
    });
    if (b.heading) {
      const H = HEADINGS[b.heading - 1];
      return <H key={i}>{runs}</H>;
    }
    if (b.list) {
      return (
        <p key={i} className="flex gap-2" style={{ paddingLeft: `${1 + b.list.level * 1.5}rem` }}>
          <span aria-hidden className="shrink-0 tabular-nums">
            {b.list.marker}
          </span>
          <span>{runs}</span>
        </p>
      );
    }
    return <p key={i}>{runs.length ? runs : " "}</p>;
  });
}
