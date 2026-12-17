import { expect, test } from "vitest";
import { resolveInlineEdit } from "./inline-edit-logic";

test("a changed, non-empty draft is saved trimmed", () => {
  expect(resolveInlineEdit("Launch", "  Launch v2 ")).toBe("Launch v2");
});

test("empty or unchanged drafts are not saved", () => {
  expect(resolveInlineEdit("Launch", "   ")).toBeNull();
  expect(resolveInlineEdit("Launch", "Launch ")).toBeNull();
  expect(resolveInlineEdit("", "")).toBeNull();
});
