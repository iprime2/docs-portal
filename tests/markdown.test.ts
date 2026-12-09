import { lexer } from "marked";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { decode, MarkdownView } from "@/app/preview/markdown-view";
import { safeHref } from "@/lib/links";

const render = (md: string) => renderToStaticMarkup(createElement(MarkdownView, { tokens: lexer(md) }));

describe("MarkdownView", () => {
  it("renders headings, emphasis, lists, code and tables", () => {
    const html = render("# Title\n\nSome **bold** and *it* `code`.\n\n1. one\n2. two\n\n- [x] done\n\n| a | b |\n|---|---|\n| 1 | 2 |\n");
    expect(html).toContain("<h1>Title</h1>");
    expect(html).toContain("<strong>bold</strong>");
    expect(html).toContain("<em>it</em>");
    expect(html).toContain("<code>code</code>");
    expect(html).toContain('<ol start="1"><li><span>one</span></li><li><span>two</span></li></ol>');
    expect(html).toMatch(/<input type="checkbox" disabled="" [^>]*checked=""\/><span>done<\/span>/);
    expect(html).toContain("<th>a</th>");
    expect(html).toContain("<td>2</td>");
  });

  it("never renders raw HTML: scripts, handlers and frames come out as text", () => {
    const html = render(
      '<script>alert(1)</script>\n\nText <img src=x onerror="alert(2)"> and <iframe src="https://example.com"></iframe>\n\n<div onclick="x()">block</div>',
    );
    expect(html).not.toMatch(/<script|<img|<iframe|<div onclick/i);
    expect(html).toContain("&lt;script&gt;alert(1)&lt;/script&gt;");
    expect(html).toContain("&lt;img src=x onerror=&quot;alert(2)&quot;&gt;");
    expect(html).toContain("&lt;iframe");
  });

  it("drops javascript: and other non-http links but keeps their text", () => {
    const html = render("[a](javascript:alert(1)) [b](data:text/html,x) [c](vbscript:x) [d](relative.md) <javascript:alert(3)>");
    expect(html).not.toMatch(/href|javascript:alert\(1\)"/);
    expect(html).toContain("<span>a</span>");
    expect(html).toContain("<span>d</span>");
  });

  it("opens http(s) links in a new tab without a referrer or opener", () => {
    expect(render("[site](https://example.com/x)")).toContain('<a href="https://example.com/x" target="_blank" rel="noopener noreferrer">site</a>');
  });

  it("shows an image's description, never loads it", () => {
    const html = render("![a chart](https://example.com/c.png)");
    expect(html).not.toContain("<img");
    expect(html).toContain("[a chart]");
  });

  it("decodes common character references as text", () => {
    expect(decode("a &amp; b &lt;x&gt; &#169; &#x263A; &bogus; &#0;")).toBe("a & b <x> © ☺ &bogus; &#0;");
    expect(render("Fish &amp; chips")).toContain("Fish &amp; chips"); // escaped once by React, not twice
  });
});

describe("safeHref", () => {
  it.each([
    ["https://example.com/a?b#c", "https://example.com/a?b#c"],
    ["http://example.com", "http://example.com/"],
    ["javascript:alert(1)", undefined],
    ["JaVaScRiPt:alert(1)", undefined],
    [" javascript:alert(1)", undefined],
    ["data:text/html,<script>", undefined],
    ["mailto:a@example.com", undefined],
    ["/api/download?path=x", undefined],
    ["", undefined],
    [null, undefined],
  ])("%s → %s", (href, expected) => expect(safeHref(href)).toBe(expected));
});
