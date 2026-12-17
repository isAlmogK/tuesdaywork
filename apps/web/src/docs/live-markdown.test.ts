import { getSchema } from "@tiptap/core";
import { MarkdownManager } from "@tiptap/markdown";
import { Marked, type marked } from "marked";
import { describe, expect, it } from "vitest";
import { itemLinkMarkdown } from "./item-links";
import { docExtensions, isAllowedHref } from "./live-markdown";

const ID = "0b9c7a52-3f1e-4d6a-9c1b-2e8f4a6d1c33";

// The editor's path: markdown → JSON, through the schema (as the editor holds it), → markdown.
function roundTrip(md: string): string {
  const extensions = docExtensions();
  const manager = new MarkdownManager({ marked: new Marked() as unknown as typeof marked, extensions });
  const doc = getSchema(extensions).nodeFromJSON(manager.parse(md));
  return manager.serialize(doc.toJSON());
}

const same = (md: string) => expect(roundTrip(md)).toBe(md);

describe("live editor markdown", () => {
  it("round-trips headings and inline marks", () => {
    same("# Launch plan\n\n## Goals\n\nSome **bold**, *italic*, ~~gone~~ and `code`.");
  });

  it("round-trips bullet, numbered and task lists", () => {
    same("- one\n- two");
    same("1. first\n2. second");
    same("- [ ] open\n- [x] done");
  });

  it("round-trips a blockquote, a code block and a rule", () => {
    same("> quoted");
    same("```ts\nconst a = 1;\n```");
    same("before\n\n---\n\nafter");
  });

  it("round-trips a table (columns padded to one width)", () => {
    same("before\n\n| Name | Owner |\n| ---- | ----- |\n| Plan | Dana  |\n\nafter");
    expect(roundTrip("| A | B |\n| - | - |\n| 1 | 2 |")).toBe("| A   | B   |\n| --- | --- |\n| 1   | 2   |");
  });

  it("round-trips links", () => {
    same("See [the site](https://example.com) or [mail](mailto:a@example.com).");
  });

  it("keeps an item link exactly as written", () => {
    same(`Next: [Write brief](tuesday://item/${ID}) today.`);
    same(itemLinkMarkdown("A [bracketed] name", ID));
  });

  it("reads item links as chips, and keeps a bare URI bare", () => {
    const extensions = docExtensions();
    const manager = new MarkdownManager({ marked: new Marked() as unknown as typeof marked, extensions });
    const json = manager.parse(`[Write brief](tuesday://item/${ID}) and tuesday://item/${ID}`);
    const nodes = json.content?.[0]?.content ?? [];
    expect(nodes.filter((n) => n.type === "itemLink").map((n) => n.attrs)).toEqual([
      { id: ID, label: "Write brief", bare: false },
      { id: ID, label: "", bare: true },
    ]);
    same(`See tuesday://item/${ID}`);
  });

  it("leaves item URIs in code alone", () => {
    same(`\`tuesday://item/${ID}\``);
  });

  it("keeps an image as written and never loads it", () => {
    same("Logo: ![the logo](https://example.com/logo.png \"Logo\")");
    const extensions = docExtensions();
    const manager = new MarkdownManager({ marked: new Marked() as unknown as typeof marked, extensions });
    const node = manager.parse("![alt](https://example.com/a.png)").content?.[0]?.content?.[0];
    expect(node).toMatchObject({ type: "image", attrs: { src: "https://example.com/a.png", alt: "alt" } });
    same("![alone](logo.png)");
    same("Badge: [![build](https://ci.example.com/b.svg)](https://ci.example.com)");
  });

  it("is stable when saved again", () => {
    const md = "# H\n\n- [ ] t\n\n| A   |\n| --- |\n| 1   |\n\n```\ncode\n```\n\n> q\n\n---\n\nend";
    expect(roundTrip(roundTrip(md))).toBe(md);
  });

  it("allows only safe links", () => {
    expect(isAllowedHref("https://example.com")).toBe(true);
    expect(isAllowedHref("mailto:a@example.com")).toBe(true);
    expect(isAllowedHref(`tuesday://item/${ID}`)).toBe(true);
    expect(isAllowedHref("javascript:alert(1)")).toBe(false);
    expect(isAllowedHref("tuesday://item/not-an-id")).toBe(false);
  });
});
