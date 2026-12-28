import { getSchema } from "@tiptap/core";
import { MarkdownManager } from "@tiptap/markdown";
import { Marked, type marked } from "marked";
import { docExtensions } from "@/docs/live-markdown";
import { splitFrontMatter } from "./markdown-file";

/** What the Live editor writes for this Markdown when nothing is edited. */
function throughLive(md: string): string {
  const extensions = docExtensions();
  const manager = new MarkdownManager({ marked: new Marked() as unknown as typeof marked, extensions });
  return manager.serialize(getSchema(extensions).nodeFromJSON(manager.parse(md)).toJSON());
}

/** The formatted result as HTML, for comparing only. White space outside code, and blank lines in a list, don't count. */
function formatted(md: string): string {
  const html = new Marked({ gfm: true, async: false }).parse(md) as string;
  return html
    .split(/(<pre>[\s\S]*?<\/pre>)/)
    .map((part, i) => (i % 2 ? part.trim() : part.replace(/\s+/g, " ").replace(/> </g, "><").trim()))
    .join("")
    .replace(/<li><p>/g, "<li>")
    .replace(/<\/p><\/li>/g, "</li>")
    .replace(/<\/p><(ul|ol)/g, "<$1");
}

const FOOTNOTE = /^ {0,3}\[\^[^\]\n]+\]:/m;
// Syntax of other Markdown tools (alerts, wiki links, maths), whose marks the Live editor would escape.
const EXTENDED = /\[!|\[\[|\$\$|\$[^$\n]*[_*\\[\]][^$\n]*\$/;

/** True for what the comparison can't see: link definitions, which show nothing themselves, and EXTENDED outside code. */
function hasHidden(md: string): boolean {
  const reader = new Marked({ gfm: true });
  let prose = md;
  let found = false;
  reader.walkTokens(reader.lexer(md), (token) => {
    if (token.type === "def") found = true;
    else if (token.type === "code" || token.type === "codespan") prose = prose.replace(token.raw, () => "");
  });
  return found || EXTENDED.test(prose);
}

/**
 * Whether the Live editor can open this file without losing anything. It rewrites Markdown in its own style, which is
 * fine, but drops or escapes what it doesn't know: HTML, comments, footnotes, front matter, maths, alerts, wiki links.
 */
export function liveSafe(md: string): boolean {
  // Neither shows in the comparison: `marked` reads them as a heading and a link, before and after.
  if (splitFrontMatter(md).front !== null || FOOTNOTE.test(md)) return false;
  const text = md.replace(/\r\n/g, "\n");
  try {
    if (hasHidden(text)) return false;
    return formatted(throughLive(text)) === formatted(text);
  } catch {
    return false;
  }
}
