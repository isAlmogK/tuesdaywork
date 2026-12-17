import { expect, test } from "vitest";
import { itemIdFromHref, itemIdsIn, itemLinkMarkdown, linkBareItemRefs, replaceQuery, urlTransform } from "./item-links";

const A = "11111111-1111-4111-8111-111111111111";
const B = "22222222-2222-4222-8222-222222222222";

test("finds linked item ids, first appearance first", () => {
  expect(itemIdsIn(`See tuesday://item/${A} and [x](tuesday://item/${B}) and tuesday://item/${A.toUpperCase()}`)).toEqual([A, B]);
  expect(itemIdFromHref(`tuesday://item/${A}`)).toBe(A);
  expect(itemIdFromHref("https://example.com")).toBeNull();
  expect(itemIdFromHref(undefined)).toBeNull();
  expect(itemIdsIn(`tuesday://item/${A} tuesday://item/${B}`, 1)).toEqual([A]);
});

test("bare item URIs become links once; links and autolinks stay as they are", () => {
  const md = `Plan: tuesday://item/${A}\n[Brief](tuesday://item/${B}) <tuesday://item/${A}>`;
  const linked = linkBareItemRefs(md);
  expect(linked).toBe(`Plan: [tuesday://item/${A}](tuesday://item/${A})\n[Brief](tuesday://item/${B}) <tuesday://item/${A}>`);
  expect(linkBareItemRefs(linked)).toBe(linked);
  expect(linkBareItemRefs(`tuesday://item/${A}`)).toBe(`[tuesday://item/${A}](tuesday://item/${A})`);
});

test("the @ picker inserts a markdown link with the item's name", () => {
  expect(itemLinkMarkdown("Fix [bug] \\ now", A)).toBe(`[Fix \\[bug\\] \\\\ now](tuesday://item/${A})`);
  expect(replaceQuery("See @wri today", 4, 8, "[Write](tuesday://item/x) ")).toEqual({ text: "See [Write](tuesday://item/x)  today", caret: 30 });
});

test("urlTransform keeps item links and drops unsafe ones", () => {
  expect(urlTransform(`tuesday://item/${A}`)).toBe(`tuesday://item/${A}`);
  expect(urlTransform("https://example.com/a")).toBe("https://example.com/a");
  expect(urlTransform("javascript:alert(1)")).toBe("");
  expect(urlTransform("tuesday://board/x")).toBe("");
});

test("urlTransform allows only http(s), mailto and fragments", () => {
  expect(urlTransform("http://example.com")).toBe("http://example.com");
  expect(urlTransform("mailto:a@example.com")).toBe("mailto:a@example.com");
  expect(urlTransform("#user-content-fn-1")).toBe("#user-content-fn-1");
  for (const url of ["JAVASCRIPT:alert(1)", " javascript:alert(1)", "data:text/html,x", "vbscript:x", "irc://x", "xmpp:a@b", "/boards/x", "file:///etc/passwd"]) {
    expect(urlTransform(url), url).toBe("");
  }
});

test("bare item URIs in code, link text and reference definitions stay as they are", () => {
  const untouched = [
    `\`tuesday://item/${A}\``,
    `\`\` a \` tuesday://item/${A} \`\``,
    `\`\`\`\ntuesday://item/${A}\n\`\`\``,
    `~~~md\nsee tuesday://item/${A}\n~~~`,
    `> \`\`\`\n> tuesday://item/${A}\n> \`\`\``,
    `Para\n\n    tuesday://item/${A}`,
    `[see tuesday://item/${A}](https://example.com)`,
    `[see tuesday://item/${A}][ref]\n\n[ref]: https://example.com`,
    `[ref]: tuesday://item/${A}`,
  ];
  for (const md of untouched) expect(linkBareItemRefs(md), md).toBe(md);
  expect(linkBareItemRefs(`\`code\` then tuesday://item/${A}\n\n\`\`\`\nx\n\`\`\`\nafter tuesday://item/${B}`))
    .toBe(`\`code\` then [tuesday://item/${A}](tuesday://item/${A})\n\n\`\`\`\nx\n\`\`\`\nafter [tuesday://item/${B}](tuesday://item/${B})`);
  expect(linkBareItemRefs(`- a\n    tuesday://item/${A}`)).toBe(`- a\n    [tuesday://item/${A}](tuesday://item/${A})`);
});
