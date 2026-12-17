import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { expect, test } from "vitest";
import type { ItemLink } from "@/lib/types";
import { Markdown } from "./markdown";

const A = "11111111-1111-4111-8111-111111111111";
const B = "22222222-2222-4222-8222-222222222222";
const C = "33333333-3333-4333-8333-333333333333";
const write: ItemLink = { itemId: A, name: "Write the brief", boardId: "board-1", boardName: "Launch", status: { name: "Done", color: "green" } };

const render = (source: string, links: Record<string, ItemLink | null> = {}) => renderToStaticMarkup(createElement(Markdown, { source, links }));

test("raw HTML is escaped, not rendered", () => {
  const html = render(`<script>alert(1)</script>\n\nHi <b onclick="x()">bold</b> <img src="https://evil.test/x.png">`);
  expect(html).not.toMatch(/<script|<b[ >]|<img/);
  expect(html).toContain("&lt;script&gt;alert(1)&lt;/script&gt;");
  expect(html).toContain("&lt;b onclick=");
});

test("unsafe links render as plain text with no href", () => {
  for (const url of ["javascript:alert(1)", "JAVASCRIPT:alert(1)", "%20javascript:alert(1)", "data:text/html,hi", "vbscript:msgbox(1)", "irc://irc.example.com"]) {
    const html = render(`[click](${url})`);
    expect(html, url).toBe(`<div class="markdown"><p>click</p></div>`);
  }
  expect(render(`[click](<  javascript:alert(1)>)`)).not.toContain("href");
});

test("external links open in a new tab without an opener; mailto and footnotes don't", () => {
  expect(render("[site](https://example.com/a)")).toContain(`<a href="https://example.com/a" target="_blank" rel="noopener noreferrer">site</a>`);
  expect(render("[mail](mailto:a@example.com)")).toContain(`<a href="mailto:a@example.com">mail</a>`);
  const footnote = render("Text[^1]\n\n[^1]: Note");
  const ref = footnote.match(/<a [^>]*>1<\/a>/)?.[0] ?? "";
  for (const attr of [`href="#user-content-fn-1"`, `id="user-content-fnref-1"`, `data-footnote-ref="true"`, `aria-describedby="footnote-label"`]) expect(ref).toContain(attr);
  expect(footnote).toContain(`class="data-footnote-backref" href="#user-content-fnref-1"`);
  expect(footnote).not.toContain("_blank");
});

test("images are never loaded: they render as a link to the image, or their alt text", () => {
  const html = render("![a chart](https://evil.test/p.png) ![](https://evil.test/q.png) ![bad](javascript:x) ![item](tuesday://item/" + A + ")");
  expect(html).not.toContain("<img");
  expect(html).toContain(`<a href="https://evil.test/p.png" target="_blank" rel="noopener noreferrer">a chart</a>`);
  expect(html).toContain(`<a href="https://evil.test/q.png" target="_blank" rel="noopener noreferrer">https://evil.test/q.png</a>`);
  expect(html).toContain(" bad ");
  expect(html).toContain(" item</p>");
});

test("item links render as chips: resolved, loading and not found", () => {
  const html = render(`See tuesday://item/${A}, [x](tuesday://item/${B}) and tuesday://item/${C}`, { [A]: write, [C]: null });
  const chips = html.match(/data-testid="item-chip"/g) ?? [];
  expect(chips).toHaveLength(3);
  expect(html).toContain(`href="/boards/board-1?item=${A}"`);
  expect(html).toContain("Write the brief");
  expect(html).toContain(">Done</span>");
  expect(html).toContain(">…</span>");
  expect(html).toContain(">Item not found</span>");
  expect(html).not.toContain("tuesday://");
});

test("item URIs inside code stay as code", () => {
  const html = render(`\`tuesday://item/${A}\`\n\n\`\`\`\ntuesday://item/${A}\n\`\`\``, { [A]: write });
  expect(html).not.toContain("item-chip");
  expect(html).toContain(`<code>tuesday://item/${A}</code>`);
});

test("with breaks, a single line break stays a line break; paragraphs, code and bare links keep working", () => {
  const html = renderToStaticMarkup(createElement(Markdown, { source: "Best,\nAlex\r\nCEO\n\n**Bold** at https://example.com/a\n\n```\na\nb\n```", breaks: true }));
  expect(html).toContain("<p>Best,<br/>\nAlex<br/>\nCEO</p>");
  expect(html).toContain(`<p><strong>Bold</strong> at <a href="https://example.com/a" target="_blank" rel="noopener noreferrer">https://example.com/a</a></p>`);
  expect(html).toContain("<code>a\nb\n</code>");
  expect(render("Best,\nAlex")).toContain("<p>Best,\nAlex</p>");
});
