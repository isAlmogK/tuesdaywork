import { expect, test } from "vitest";
import { makeColumn, makeItem } from "@/test/fixtures";
import { computedSortKey, computedValue, formatComputed, numberFormatOf } from "./computed";

const hours = makeColumn({ id: "h", scope: "subitem", type: "numbers", title: "Hours", settings: { unit: "h", unitPosition: "right", decimals: 1 } });
const span = makeColumn({ id: "s", scope: "subitem", type: "timeline", title: "Timeline" });
const cost = makeColumn({ id: "cost", type: "numbers", title: "Cost" });
const total = makeColumn({ id: "t", type: "rollup", settings: { sourceColumnId: "h", function: "sum" } });
const range = makeColumn({ id: "r", type: "rollup", settings: { sourceColumnId: "s", function: "span" } });
const yearly = makeColumn({ id: "y", type: "formula", settings: { expression: "{cost} * 12", unit: "$", unitPosition: "left", decimals: 2 } });
const parent = makeItem({ id: "p", values: { cost: 10 } });
const subs = [
  makeItem({ parentId: "p", values: { h: 2, s: { from: "2026-01-05", to: "2026-01-09" } } }),
  makeItem({ parentId: "p", values: { h: 1.5, s: { from: "2026-01-02", to: "2026-01-03" } } }),
];
const ctx = { itemColumns: [cost, total, range, yearly], subitemColumns: [hours, span], subitemsOf: (id: string) => (id === "p" ? subs : []) };

test("rollup and formula values come from @tuesday/core/computed", () => {
  expect(computedValue(total, parent, ctx)).toEqual({ kind: "number", value: 3.5 });
  expect(computedValue(range, parent, ctx)).toEqual({ kind: "range", from: "2026-01-02", to: "2026-01-09" });
  expect(computedValue(yearly, parent, ctx)).toEqual({ kind: "number", value: 120 });
  expect(computedValue(cost, parent, ctx)).toBeNull();
});

test("a rollup without its own unit formats like its numbers source", () => {
  expect(numberFormatOf(total, ctx)).toEqual({ unit: "h", unitPosition: "right", decimals: 1 });
  expect(numberFormatOf(makeColumn({ type: "rollup", settings: { sourceColumnId: "h", function: "count" } }), ctx)).toEqual({ unit: "", unitPosition: "right", decimals: 0 });
  expect(numberFormatOf(yearly, ctx)).toEqual({ unit: "$", unitPosition: "left", decimals: 2 });
});

test("formatting each kind", () => {
  const today = new Date(2026, 0, 15);
  const fmt = { unit: "$", unitPosition: "left" as const, decimals: 2 };
  expect(formatComputed({ kind: "number", value: 1234.5 }, fmt, today)).toBe("$1,234.50");
  expect(formatComputed({ kind: "text", value: "N/A" }, fmt, today)).toBe("N/A");
  expect(formatComputed({ kind: "boolean", value: true }, fmt, today)).toBe("Yes");
  expect(formatComputed({ kind: "date", value: "2026-01-20" }, fmt, today)).toBe("Jan 20");
  expect(formatComputed({ kind: "range", from: "2026-01-02", to: "2026-01-09" }, fmt, today)).toBe("Jan 2 – Jan 9");
  expect(formatComputed({ kind: "error", message: "Division by zero" }, fmt, today)).toBe("Error");
  expect(formatComputed(null, fmt, today)).toBe("");
});

test("sort keys", () => {
  expect(computedSortKey({ kind: "number", value: 3 })).toBe(3);
  expect(computedSortKey({ kind: "text", value: "B" })).toBe("b");
  expect(computedSortKey({ kind: "boolean", value: true })).toBe(1);
  expect(computedSortKey({ kind: "date", value: "2026-01-20" })).toBe("2026-01-20");
  expect(computedSortKey({ kind: "range", from: "2026-01-02", to: "2026-01-09" })).toBe("2026-01-02 2026-01-09");
  expect(computedSortKey({ kind: "error", message: "x" })).toBeNull();
  expect(computedSortKey(null)).toBeNull();
});
