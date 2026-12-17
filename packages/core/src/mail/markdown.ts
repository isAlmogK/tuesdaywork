export function escapeHtml(text: string): string {
  return text.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;").replace(/'/g, "&#39;");
}

/** Inline formatting on already-escaped text: [links](https://…), **bold** and *italic*. */
function inline(escaped: string): string {
  return escaped
    .replace(/\[([^\]]+)\]\((https?:\/\/[^\s)]+)\)/g, (_m, text: string, url: string) => `<a href="${url}">${text}</a>`)
    .replace(/\*\*([^*]+)\*\*/g, "<strong>$1</strong>")
    .replace(/(^|[^*])\*([^*\s][^*]*)\*/g, "$1<em>$2</em>");
}

/** Square brackets in filled-in text, as private-use characters until the HTML is done (see markdownToHtml). */
const OPEN = "\uE000", CLOSE = "\uE001";

/**
 * Text someone else wrote (an item's name, a form answer), to put into a body for markdownToHtml: it can't make a link
 * of its own, so no address hides behind its words.
 */
export function withoutLinks(text: string): string {
  return text.replaceAll("[", OPEN).replaceAll("]", CLOSE);
}

/**
 * Simple, safe HTML for an email body: paragraphs (blank lines), line breaks, "- " lists, **bold**, *italic* and
 * [text](https://…) links. Everything is escaped first, so no HTML from the rule or the item gets through.
 */
export function markdownToHtml(markdown: string): string {
  const blocks = escapeHtml(markdown.replace(/\r\n/g, "\n")).split(/\n{2,}/).map((b) => b.trim()).filter(Boolean);
  return blocks.map((block) => {
    const lines = block.split("\n");
    if (lines.every((l) => /^[-*] /.test(l))) return `<ul>${lines.map((l) => `<li>${inline(l.slice(2))}</li>`).join("")}</ul>`;
    return `<p>${lines.map(inline).join("<br>")}</p>`;
  }).join("\n").replaceAll(OPEN, "[").replaceAll(CLOSE, "]");
}
