import { expect, test } from "vitest";
import { formatTags, parseTags } from "./value";

test("parseTags splits on commas, trims and drops duplicates", () => {
  expect(parseTags(" design, Launch ,design,, launch ")).toEqual({ ok: true, value: ["design", "Launch"] });
});

test("an empty input clears the tags", () => {
  expect(parseTags("  , ")).toEqual({ ok: true, value: null });
});

test("long tags and too many tags are refused", () => {
  expect(parseTags("a".repeat(41)).ok).toBe(false);
  expect(parseTags(Array.from({ length: 31 }, (_, i) => `t${i}`).join(",")).ok).toBe(false);
});

test("formatTags joins tags for editing", () => {
  expect(formatTags(["a", "b"])).toBe("a, b");
  expect(formatTags(undefined)).toBe("");
});
