import { expect, test } from "vitest";
import { embedCode, isFramed, leaveForm } from "./embed";

test("the embed code is one iframe with the form's link and title", () => {
  expect(embedCode("https://tuesdaywork.com/f/abc", "Book a demo")).toBe(
    '<iframe src="https://tuesdaywork.com/f/abc" title="Book a demo" width="100%" height="700" style="border:0" loading="lazy"></iframe>',
  );
});

test("a title can't break out of the embed code", () => {
  expect(embedCode("https://tuesdaywork.com/f/abc", 'Say "hi" <script> & go')).toContain('title="Say &quot;hi&quot; &lt;script&gt; &amp; go"');
});

test("a form without a title is still named", () => {
  expect(embedCode("https://tuesdaywork.com/f/abc", "  ")).toContain('title="Form"');
});

const page = (framed: boolean, blocked = false) => {
  const went: string[] = [];
  const win = { location: { assign: (url: string) => went.push(`frame ${url}`) } } as Record<string, unknown>;
  win.self = win;
  win.top = framed ? { location: { set href(url: string) { if (blocked) throw new Error("SecurityError"); went.push(`page ${url}`); } } } : win;
  return { win: win as unknown as Window, went };
};

test("after submitting, a form on its own page goes to its link", () => {
  const { win, went } = page(false);
  expect(isFramed(win)).toBe(false);
  leaveForm("https://example.com/thanks", win);
  expect(went).toEqual(["frame https://example.com/thanks"]);
});

test("an embedded form sends the whole page to its link, not just the frame", () => {
  const { win, went } = page(true);
  expect(isFramed(win)).toBe(true);
  leaveForm("https://example.com/thanks", win);
  expect(went).toEqual(["page https://example.com/thanks"]);
});

test("when the browser refuses to move the page, the form stays and its Continue link is the way on", () => {
  const { win, went } = page(true, true);
  expect(() => leaveForm("https://example.com/thanks", win)).not.toThrow();
  expect(went).toEqual([]);
});
