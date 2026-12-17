import { expect, test } from "vitest";
import { parseText } from "./value";

test("text is trimmed; empty text clears the value", () => {
  expect(parseText("  Draft the brief ")).toEqual({ ok: true, value: "Draft the brief" });
  expect(parseText("   ")).toEqual({ ok: true, value: null });
});

test("text longer than 2,000 characters is refused", () => {
  expect(parseText("x".repeat(2001)).ok).toBe(false);
});
