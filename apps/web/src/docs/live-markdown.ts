import { type AnyExtension, Node } from "@tiptap/core";
import { Paragraph } from "@tiptap/extension-paragraph";
import { TaskItem, TaskList } from "@tiptap/extension-list";
import { Table, TableCell, TableHeader, TableRow } from "@tiptap/extension-table";
import { Markdown } from "@tiptap/markdown";
import StarterKit from "@tiptap/starter-kit";
import { Marked, type marked } from "marked";
import { itemIdFromHref, itemLinkLabel, itemUri } from "./item-links";

// The markdown ↔ editor schema for the live doc editor. No React and no DOM, so tests can run it headless.

const UUID = "[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}";
// [text](tuesday://item/{id}), the form `@` inserts. Text is anything but an unescaped ].
const FULL = new RegExp(`^\\[((?:\\\\.|[^\\]\\\\])*)\\]\\(tuesday://item/(${UUID})\\)`, "i");
// A bare URI, like linkBareItemRefs: not right after (, <, [, a word character or /.
const BARE = new RegExp(`^tuesday://item/(${UUID})`, "i");
const BARE_BEFORE = /[(<[\w/]$/;
const LINKED_IMAGE = /^\[!\[((?:\\.|[^\]\\])*)\]\(([^)\s]*)(?:\s+"[^"]*")?\)\]\([^)\s]*(?:\s+"[^"]*")?\)/;
const START = new RegExp(`\\[(?:\\\\.|[^\\]\\\\])*\\]\\(tuesday://item/${UUID}\\)|tuesday://item/${UUID}`, "i");

/** Links the editor keeps: http(s), mailto and tuesday://item/{id}. Anything else is shown without an href. */
export function isAllowedHref(href: string | undefined): boolean {
  return !!href && (/^(?:https?|mailto):/i.test(href) || itemIdFromHref(href) !== null);
}

/**
 * A tuesday://item link, shown as a chip. `label` is the link text as written in markdown (escapes kept), so the
 * source round-trips; `bare` marks a bare URI, which is written back bare.
 */
export const ItemLinkNode = Node.create({
  name: "itemLink",
  group: "inline",
  inline: true,
  atom: true,
  selectable: true,

  addAttributes() {
    return {
      id: { default: null },
      label: { default: "" },
      bare: { default: false },
    };
  },

  parseHTML() {
    return [
      {
        tag: "span[data-item-link]",
        getAttrs: (el) => {
          const id = itemIdFromHref(itemUri(el.getAttribute("data-item-link") ?? ""));
          return id ? { id, label: el.getAttribute("data-label") ?? "" } : false;
        },
      },
    ];
  },

  renderHTML({ node }) {
    return ["span", { "data-item-link": node.attrs.id, "data-label": node.attrs.label }, node.attrs.label || itemUri(node.attrs.id)];
  },

  renderText({ node }) {
    return node.attrs.bare ? itemUri(node.attrs.id) : `[${node.attrs.label}](${itemUri(node.attrs.id)})`;
  },

  markdownTokenName: "itemLink",

  markdownTokenizer: {
    name: "itemLink",
    level: "inline",
    start: (src) => src.search(START),
    tokenize: (src, tokens) => {
      const full = FULL.exec(src);
      if (full) return { type: "itemLink", raw: full[0], label: full[1]!, id: full[2]!.toLowerCase(), bare: false };
      const bare = BARE.exec(src);
      const before = tokens.at(-1)?.raw ?? "";
      if (bare && !BARE_BEFORE.test(before)) return { type: "itemLink", raw: bare[0], label: "", id: bare[1]!.toLowerCase(), bare: true };
      return undefined;
    },
  },

  parseMarkdown: (token, h) => h.createNode("itemLink", { id: token.id, label: token.label, bare: token.bare }),

  renderMarkdown: (node) => {
    const id = node.attrs?.id as string;
    return node.attrs?.bare ? itemUri(id) : `[${node.attrs?.label ?? ""}](${itemUri(id)})`;
  },
});

/** The attributes `@` gives a picked item: the link text is the item's name, escaped like itemLinkMarkdown. */
export const pickedItemLink = (item: { id: string; name: string }) => ({ id: item.id, label: itemLinkLabel(item.name), bare: false });

/**
 * A markdown image. Images are never loaded: like the renderer, a web image shows as a link with its alt text,
 * anything else as the alt text. The source is kept as written.
 */
export const MarkdownImage = Node.create({
  name: "image",
  group: "inline",
  inline: true,
  atom: true,
  selectable: true,

  addAttributes() {
    return {
      src: { default: "" },
      alt: { default: "" },
      raw: { default: "" },
    };
  },

  parseHTML() {
    return [
      {
        tag: "[data-md-image]",
        getAttrs: (el) => ({ src: el.getAttribute("data-src") ?? "", alt: el.getAttribute("data-alt") ?? "", raw: el.getAttribute("data-raw") ?? "" }),
      },
    ];
  },

  renderHTML({ node }) {
    const { src, alt, raw } = node.attrs as { src: string; alt: string; raw: string };
    const data = { "data-md-image": "", "data-src": src, "data-alt": alt, "data-raw": raw };
    if (/^https?:/i.test(src)) return ["a", { ...data, href: src, title: src, target: "_blank", rel: "noopener noreferrer" }, alt || src];
    return ["span", data, alt];
  },

  renderText({ node }) {
    return node.attrs.alt as string;
  },

  markdownTokenName: "image",

  // A linked image, [![alt](src)](href), is kept whole: the link mark can't hold an inline node.
  markdownTokenizer: {
    name: "linkedImage",
    level: "inline",
    start: (src) => src.indexOf("[!["),
    tokenize: (src) => {
      const m = LINKED_IMAGE.exec(src);
      return m ? { type: "image", raw: m[0], text: m[1]!, href: m[2]! } : undefined;
    },
  },

  parseMarkdown: (token, h) => h.createNode("image", { src: token.href ?? "", alt: token.text ?? "", raw: token.raw ?? "" }),

  renderMarkdown: (node) => {
    const { src = "", alt = "", raw = "" } = (node.attrs ?? {}) as { src?: string; alt?: string; raw?: string };
    return raw || `![${alt.replace(/[\\[\]]/g, (c) => `\\${c}`)}](${src})`;
  },
});

// A paragraph holding only an image stays a paragraph: the default unwraps the image to the top level, where an
// inline node can't go.
const MarkdownParagraph = Paragraph.extend({
  parseMarkdown(token, h) {
    const tokens = token.tokens ?? [];
    if (tokens.length === 1 && tokens[0]?.type === "image") return h.createNode("paragraph", undefined, h.parseInline(tokens));
    return this.parent!(token, h);
  },
});

// The table writer pads itself with newlines, which became an extra empty paragraph on every round trip.
const MarkdownTable = Table.extend({
  renderMarkdown(node, h, ctx) {
    return (this.parent?.(node, h, ctx) ?? "").trim();
  },
});

/**
 * The editor's extensions. Each call gets its own `marked` instance: the markdown extension registers its
 * tokenizers with marked on every editor, and the shared default instance would collect them forever.
 */
export function docExtensions({ itemLink = ItemLinkNode }: { itemLink?: AnyExtension } = {}): AnyExtension[] {
  return [
    StarterKit.configure({
      underline: false, // not markdown
      paragraph: false, // MarkdownParagraph below
      link: {
        openOnClick: false,
        autolink: true,
        linkOnPaste: true,
        defaultProtocol: "https",
        isAllowedUri: (url) => isAllowedHref(url),
      },
    }),
    MarkdownParagraph,
    TaskList,
    TaskItem.configure({ nested: true }),
    MarkdownTable,
    TableRow,
    TableHeader,
    TableCell,
    MarkdownImage,
    itemLink,
    Markdown.configure({ marked: new Marked() as unknown as typeof marked }),
  ];
}
