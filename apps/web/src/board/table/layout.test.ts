import { expect, test } from "vitest";
import { HEADER_HEIGHT, clampWidth, columnTemplate, widthOf } from "./layout";

test("the template has the name column, one track per column and the add-column track", () => {
  expect(columnTemplate([{ type: "status" }, { type: "date" }])).toEqual({ template: "360px 140px 140px 48px", width: 688 });
});

test("unknown column types get the default width", () => {
  expect(columnTemplate([{ type: "mirror" }]).template).toBe("360px 140px 48px");
});

test("the header row is 40px tall (readability)", () => {
  expect(HEADER_HEIGHT).toBe(40);
});

test("a column's own width wins over its type's width, kept within 80–600", () => {
  expect(columnTemplate([{ type: "status", settings: { width: 222 } }, { type: "date" }]).template).toBe("360px 222px 140px 48px");
  expect(widthOf({ type: "status", settings: { width: 20 } })).toBe(80);
  expect(widthOf({ type: "status", settings: { width: 9000 } })).toBe(600);
  expect(widthOf({ type: "status", settings: { width: "wide" } })).toBe(140);
  expect(clampWidth(123.6)).toBe(124);
});
