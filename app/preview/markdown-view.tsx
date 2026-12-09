import type { ReactNode } from "react";
import type { Token, Tokens } from "marked";
import { safeHref } from "@/lib/links";

/**
 * Markdown as React elements, from the tokens of marked's lexer: no HTML string is ever made, so nothing in
 * the document can run. Raw HTML in it is shown as its text; links are kept only for http(s) URLs and open
 * in a new tab; images show their description only (the page loads nothing from other sites).
 */
export function MarkdownView({ tokens }: { tokens: Token[] }) {
  return <div className={PROSE}>{blocks(tokens)}</div>;
}

// Plain Tailwind, scoped to this view (the app has no typography plugin).
export const PROSE =
  "flex-1 overflow-auto rounded-xl border bg-card p-4 text-[15px] leading-relaxed break-words shadow-xs sm:p-6 [&_h1]:mt-6 [&_h1]:mb-3 [&_h1]:text-2xl [&_h1]:font-semibold [&_h2]:mt-6 [&_h2]:mb-3 [&_h2]:text-xl [&_h2]:font-semibold [&_h3]:mt-5 [&_h3]:mb-2 [&_h3]:text-lg [&_h3]:font-semibold [&_h4]:mt-4 [&_h4]:mb-2 [&_h4]:font-semibold [&_h5]:font-semibold [&_h6]:font-semibold [&>:first-child]:mt-0 [&_p]:my-3 [&_ul]:my-3 [&_ul]:list-disc [&_ul]:pl-6 [&_ol]:my-3 [&_ol]:list-decimal [&_ol]:pl-6 [&_li]:my-1 [&_blockquote]:my-3 [&_blockquote]:border-l-4 [&_blockquote]:pl-4 [&_blockquote]:text-muted-foreground [&_pre]:my-3 [&_pre]:overflow-auto [&_pre]:rounded-lg [&_pre]:bg-muted [&_pre]:p-3 [&_code]:font-mono [&_code]:text-[13px] [&_:not(pre)>code]:rounded [&_:not(pre)>code]:bg-muted [&_:not(pre)>code]:px-1 [&_a]:text-brand [&_a]:underline [&_hr]:my-6 [&_table]:my-3 [&_table]:border-collapse [&_td]:border [&_td]:px-2 [&_td]:py-1 [&_th]:border [&_th]:bg-muted [&_th]:px-2 [&_th]:py-1 [&_th]:text-left";

const HEADINGS = ["h1", "h2", "h3", "h4", "h5", "h6"] as const;

function blocks(tokens: Token[]): ReactNode[] {
  return tokens.map((t, i) => {
    switch (t.type) {
      case "heading": {
        const H = HEADINGS[Math.min(Math.max(t.depth, 1), 6) - 1];
        return <H key={i}>{inline(t.tokens ?? [])}</H>;
      }
      case "paragraph":
        return <p key={i}>{inline(t.tokens ?? [])}</p>;
      case "blockquote":
        return <blockquote key={i}>{blocks(t.tokens ?? [])}</blockquote>;
      case "code":
        return (
          <pre key={i}>
            <code>{t.text}</code>
          </pre>
        );
      case "hr":
        return <hr key={i} />;
      case "list": {
        const items = (t.items as Tokens.ListItem[]).map((item, j) => (
          <li key={j} className={item.task ? "list-none" : undefined}>
            {blocks(item.tokens)}
          </li>
        ));
        return t.ordered ? (
          <ol key={i} start={typeof t.start === "number" ? t.start : undefined}>
            {items}
          </ol>
        ) : (
          <ul key={i}>{items}</ul>
        );
      }
      case "table":
        return (
          <div key={i} className="overflow-x-auto">
            <table>
              <thead>
                <tr>
                  {(t.header as Tokens.TableCell[]).map((cell, j) => (
                    <th key={j}>{inline(cell.tokens)}</th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {(t.rows as Tokens.TableCell[][]).map((row, j) => (
                  <tr key={j}>
                    {row.map((cell, k) => (
                      <td key={k}>{inline(cell.tokens)}</td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        );
      case "html":
        return <p key={i}>{t.text}</p>;
      case "text": // loose text in a list item
        return <span key={i}>{t.tokens ? inline(t.tokens) : decode(t.text)}</span>;
      case "checkbox":
        return <input key={i} type="checkbox" checked={t.checked} disabled className="mr-2 align-middle" />;
      case "space":
      case "def":
        return null;
      default:
        return "text" in t && typeof t.text === "string" ? <p key={i}>{t.text}</p> : null;
    }
  });
}

function inline(tokens: Token[]): ReactNode[] {
  return tokens.map((t, i) => {
    switch (t.type) {
      case "text":
        return t.tokens ? <span key={i}>{inline(t.tokens)}</span> : decode(t.text);
      case "escape":
        return decode(t.text);
      case "strong":
        return <strong key={i}>{inline(t.tokens ?? [])}</strong>;
      case "em":
        return <em key={i}>{inline(t.tokens ?? [])}</em>;
      case "del":
        return <del key={i}>{inline(t.tokens ?? [])}</del>;
      case "codespan":
        return <code key={i}>{t.text}</code>;
      case "br":
        return <br key={i} />;
      case "link": {
        const href = safeHref(t.href);
        const children = inline(t.tokens ?? []);
        return href ? (
          <a key={i} href={href} target="_blank" rel="noopener noreferrer">
            {children}
          </a>
        ) : (
          <span key={i}>{children}</span>
        );
      }
      case "image":
        return t.text ? (
          <span key={i} className="text-muted-foreground italic">
            [{t.text}]
          </span>
        ) : null;
      case "checkbox":
        return <input key={i} type="checkbox" checked={t.checked} disabled className="mr-2 align-middle" />;
      default: // inline HTML and anything unknown: its text, never markup
        return "text" in t && typeof t.text === "string" ? t.text : null;
    }
  });
}

const NAMED: Record<string, string> = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'", nbsp: " " };

/** The few HTML character references Markdown text commonly holds, decoded as text. */
export function decode(text: string): string {
  return text.replace(/&(#x[0-9a-f]{1,6}|#\d{1,7}|[a-z]+);/gi, (whole, ref: string) => {
    if (ref[0] !== "#") return NAMED[ref.toLowerCase()] ?? whole;
    const code = ref[1] === "x" || ref[1] === "X" ? parseInt(ref.slice(2), 16) : parseInt(ref.slice(1), 10);
    return code > 0 && code <= 0x10ffff ? String.fromCodePoint(code) : whole;
  });
}
