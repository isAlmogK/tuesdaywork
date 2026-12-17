import { expect, test } from "vitest";
import { linkLabel, parseLink } from "./value";

test("a bare domain gets https and keeps the existing link text", () => {
  expect(parseLink("example.com/docs", { url: "https://old.example", text: "Docs" })).toEqual({ ok: true, value: { url: "https://example.com/docs", text: "Docs" } });
});

test("empty input clears the link; non-web schemes are refused", () => {
  expect(parseLink("  ", undefined)).toEqual({ ok: true, value: null });
  expect(parseLink("javascript:alert(1)", undefined).ok).toBe(false);
  expect(parseLink("http://", undefined).ok).toBe(false);
});

test("the label is the text, or the host and path", () => {
  expect(linkLabel({ url: "https://example.com/a/", text: "Spec" })).toBe("Spec");
  expect(linkLabel({ url: "https://www.example.com/a/" })).toBe("example.com/a");
});
