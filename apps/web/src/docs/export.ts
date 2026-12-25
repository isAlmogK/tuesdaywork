// Exporting a doc as a Markdown file: used in the browser (the doc's Export menu), by the print page and by the full
// team export on the server. No React and no runtime imports from core.

const UUID = "[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}";
/** A link to an item with its words, or the address on its own. */
const ITEM_REF = new RegExp(`\\[((?:\\\\.|[^\\]\\\\])*)\\]\\(tuesday://item/(${UUID})\\)|tuesday://item/(${UUID})`, "gi");

type Links = Record<string, { boardId: string } | null | undefined>;

/** The doc as a Markdown file: its title as the first heading, and links to items as links to the web app. A link to
 *  an item that is gone keeps its words. */
export function docMarkdown({ title, body, links, origin }: { title: string; body: string; links: Links; origin: string }): string {
  const address = (id: string) => {
    const link = links[id.toLowerCase()];
    return link ? `${origin.replace(/\/+$/, "")}/boards/${link.boardId}?item=${id.toLowerCase()}` : null;
  };
  const text = body.replace(ITEM_REF, (whole, words: string | undefined, linked: string | undefined, bare: string | undefined) => {
    const url = address((linked ?? bare)!);
    if (words === undefined) return url ?? whole;
    return url ? `[${words}](${url})` : words;
  }).trim();
  const heading = `# ${title}`;
  if (text === heading || text.startsWith(`${heading}\n`)) return `${text}\n`;
  return text ? `${heading}\n\n${text}\n` : `${heading}\n`;
}

/** Windows keeps these names for devices, with or without an extension. */
const DEVICE = /^(con|prn|aux|nul|com\d|lpt\d)(?=\.|$)/i;

/** A name as a file name without its extension: no characters a file system refuses, at most 100 long. */
export function fileBase(name: string): string {
  const clean = name.replace(/[\\/:*?"<>|\u0000-\u001f\u007f]+/g, " ").replace(/\s+/g, " ").trim()
    .slice(0, 100).replace(/^[. ]+|[. ]+$/g, "");
  return clean.replace(DEVICE, "$1_") || "Untitled";
}
