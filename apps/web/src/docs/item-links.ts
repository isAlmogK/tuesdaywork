import { defaultUrlTransform } from "react-markdown";

const UUID = "[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}";
const HREF = new RegExp(`^tuesday://item/(${UUID})$`, "i");
const ANY = new RegExp(`tuesday://item/(${UUID})`, "gi");
// A bare URI: not right after a link's (, an autolink's <, a [, or a longer word or path.
const BARE = new RegExp(`(^|[^(<\\[\\w/])tuesday://item/(${UUID})`, "gi");
// Inline spans left alone: code spans, links and images with their text ([..](..), [..][..], [..]), autolinks and tags.
const INLINE_KEEP = /(?<!`)(`+)(?!`)[\s\S]*?(?<!`)\1(?!`)|!?\[(?:\\.|[^\]\\])*\](?:\((?:\\.|[^)\\])*\)|\[(?:\\.|[^\]\\])*\])?|<[^>\s]+>/g;
const FENCE = /^(?:\s*>)*\s*(`{3,}|~{3,})/;
const REF_DEF = /^ {0,3}\[(?:\\.|[^\]\\])+\]:/;
const INDENTED = /^(?: {4}|\t)/;
const SAFE_PROTOCOL = /^(?:https?|mailto):/i;

export const itemUri = (id: string) => `tuesday://item/${id}`;

export function itemIdFromHref(href: string | undefined): string | null {
  const m = href ? HREF.exec(href) : null;
  return m ? m[1]!.toLowerCase() : null;
}

/** Linked item ids, first appearance first, without repeats; at most `limit` of them. */
export function itemIdsIn(markdown: string, limit?: number): string[] {
  return [...new Set([...markdown.matchAll(ANY)].map((m) => m[1]!.toLowerCase()))].slice(0, limit);
}

const linkBare = (text: string) => text.replace(BARE, (_m, before: string, id: string) => `${before}[${itemUri(id)}](${itemUri(id)})`);

/** Rewrites bare URIs in prose, skipping inline code, links and autolinks. */
function linkBareInline(text: string): string {
  let out = "";
  let last = 0;
  for (const m of text.matchAll(INLINE_KEEP)) {
    out += linkBare(text.slice(last, m.index)) + m[0];
    last = m.index + m[0].length;
  }
  return out + linkBare(text.slice(last));
}

/**
 * Turns bare tuesday://item/{id} text into links, so the preview renders it as a chip. Safe to run twice.
 * Code (fenced, indented, inline), link text and link reference definitions stay as they are.
 */
export function linkBareItemRefs(markdown: string): string {
  const lines = markdown.split("\n");
  const out: string[] = [];
  let prose: string[] = [];
  const flush = () => {
    if (prose.length) out.push(linkBareInline(prose.join("\n")));
    prose = [];
  };
  let fence: { char: string; length: number } | null = null;
  let inIndented = false; // inside an indented code block
  let prevBlank = true;
  for (const line of lines) {
    const blank = line.trim() === "";
    const fenceMark = FENCE.exec(line)?.[1];
    if (fence) {
      out.push(line);
      if (fenceMark?.[0] === fence.char && fenceMark.length >= fence.length && line.trimEnd().endsWith(fenceMark)) fence = null;
    } else if (fenceMark) {
      flush();
      fence = { char: fenceMark[0]!, length: fenceMark.length };
      inIndented = false;
      out.push(line);
    } else if (inIndented ? blank || INDENTED.test(line) : !blank && prevBlank && INDENTED.test(line)) {
      flush();
      inIndented = true;
      out.push(line);
    } else if (REF_DEF.test(line)) {
      flush();
      inIndented = false;
      out.push(line);
    } else {
      inIndented = false;
      prose.push(line);
    }
    prevBlank = blank;
  }
  flush();
  return out.join("\n");
}

/** An item's name as link text: brackets and backslashes escaped. */
export const itemLinkLabel = (name: string) => name.replace(/[\\[\]]/g, (c) => `\\${c}`);

/** What `@` inserts: a link whose text is the item's name. */
export function itemLinkMarkdown(name: string, id: string): string {
  return `[${itemLinkLabel(name)}](${itemUri(id)})`;
}

/** Replaces text[start, caret) (an "@query") with `insert`; the caret goes after it. */
export function replaceQuery(text: string, start: number, caret: number, insert: string): { text: string; caret: number } {
  return { text: text.slice(0, start) + insert + text.slice(caret), caret: start + insert.length };
}

/** Only http(s), mailto, #fragments and tuesday://item/{id} (rendered as a chip) survive; anything else becomes "". */
export function urlTransform(url: string): string {
  if (HREF.test(url)) return url;
  const safe = defaultUrlTransform(url);
  return safe.startsWith("#") || SAFE_PROTOCOL.test(safe) ? safe : "";
}
