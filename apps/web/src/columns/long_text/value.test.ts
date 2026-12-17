import { expect, test } from "vitest";
import { firstLine, parseLongText } from "./value";

test("long text keeps line breaks; blank text clears the value", () => {
  expect(parseLongText("Line one\nLine two\n")).toEqual({ ok: true, value: "Line one\nLine two" });
  expect(parseLongText(" \n ")).toEqual({ ok: true, value: null });
  expect(parseLongText("x".repeat(100_001)).ok).toBe(false);
});

test("the cell shows the first non-empty line", () => {
  expect(firstLine("\n\nHello\nWorld")).toBe("Hello");
  expect(firstLine(undefined)).toBe("");
});
