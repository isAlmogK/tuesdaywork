import { expect, test } from "vitest";
import { makeColumn, makeItem } from "@/test/fixtures";
import { summarize } from "./summary";

const labels = [
  { id: "w", name: "Working on it", color: "orange" },
  { id: "d", name: "Done", color: "green" },
  { id: "s", name: "Stuck", color: "red" },
];
const status = makeColumn({ id: "st", type: "status", settings: { labels } });
const hours = (summary?: string) => makeColumn({ id: "n", type: "numbers", settings: { unit: "h", ...(summary ? { summary } : {}) } });
const owner = makeColumn({ id: "own", type: "people" });
const due = makeColumn({ id: "due", type: "date" });
const today = new Date(2026, 10, 14);

test("status: label counts in label order, unused labels left out", () => {
  const items = [makeItem({ values: { st: "d" } }), makeItem({ values: { st: "w" } }), makeItem({ values: { st: "d" } }), makeItem()];
  expect(summarize(status, items)).toEqual({ kind: "labels", total: 4, segments: [{ label: labels[0], count: 1 }, { label: labels[1], count: 2 }] });
  expect(summarize(status, [])).toBeNull();
});

test("numbers: sum by default, then avg, min, max, count and none", () => {
  const items = [2, 4, 9].map((n) => makeItem({ values: { n } })).concat(makeItem());
  expect(summarize(hours(), items)).toEqual({ kind: "text", text: "15 h" });
  expect(summarize(hours("avg"), items)).toEqual({ kind: "text", text: "5 h" });
  expect(summarize(hours("min"), items)).toEqual({ kind: "text", text: "2 h" });
  expect(summarize(hours("max"), items)).toEqual({ kind: "text", text: "9 h" });
  expect(summarize(hours("count"), items)).toEqual({ kind: "text", text: "3" });
  expect(summarize(hours("none"), items)).toBeNull();
  expect(summarize(hours(), [makeItem()])).toBeNull();
});

test("people: everyone in the group once, in first-seen order; nothing for one person alone", () => {
  const items = [makeItem({ values: { own: ["u2", "u1"] } }), makeItem({ values: { own: ["u1", "u3"] } }), makeItem()];
  expect(summarize(owner, items)).toEqual({ kind: "people", ids: ["u2", "u1", "u3"] });
  expect(summarize(owner, [makeItem({ values: { own: ["u1"] } }), makeItem({ values: { own: ["u1"] } })])).toBeNull();
  expect(summarize(owner, [makeItem()])).toBeNull();
});

test("date: earliest to latest", () => {
  const items = [{ date: "2026-11-20" }, { date: "2026-11-03" }, { date: "2026-11-12", time: "09:00" }].map((d) => makeItem({ values: { due: d } }));
  expect(summarize(due, items, today)).toEqual({ kind: "text", text: "Nov 3 – Nov 20" });
  expect(summarize(due, [makeItem({ values: { due: { date: "2026-11-03" } } })], today)).toEqual({ kind: "text", text: "Nov 3" });
  expect(summarize(due, [], today)).toBeNull();
});

test("text and checkbox columns have no summary", () => {
  expect(summarize(makeColumn({ type: "text" }), [makeItem()])).toBeNull();
  expect(summarize(makeColumn({ type: "checkbox" }), [makeItem()])).toBeNull();
});

// Formula and Rollup columns: the group's line is worked out from each item's computed value.
const cost = makeColumn({ id: "cost", type: "numbers", title: "Cost" });
const subHours = makeColumn({ id: "h", scope: "subitem", type: "numbers", title: "Hours", settings: { unit: "h", unitPosition: "right" } });
const subSpan = makeColumn({ id: "s", scope: "subitem", type: "timeline", title: "Timeline" });
const yearly = (settings: Record<string, unknown> = {}) =>
  makeColumn({ id: "y", type: "formula", settings: { expression: "{cost} * 12", unit: "$", unitPosition: "left", decimals: 2, ...settings } });
const rollup = (fn: string, source = "h", settings: Record<string, unknown> = {}) =>
  makeColumn({ id: `r-${fn}`, type: "rollup", settings: { sourceColumnId: source, function: fn, ...settings } });
const a = makeItem({ id: "a", values: { cost: 10 } });
const b = makeItem({ id: "b", values: { cost: 2.5 } });
const c = makeItem({ id: "c" });
const subsOf: Record<string, ReturnType<typeof makeItem>[]> = {
  a: [makeItem({ parentId: "a", values: { h: 2, s: { from: "2026-11-02", to: "2026-11-06" } } }), makeItem({ parentId: "a", values: { h: 4 } })],
  b: [makeItem({ parentId: "b", values: { h: 9, s: { from: "2026-11-09", to: "2026-11-20" } } })],
};
const ctx = { itemColumns: [cost, yearly()], subitemColumns: [subHours, subSpan], subitemsOf: (id: string) => subsOf[id] ?? [] };

test("formula: number results are summed by default, in the column's format", () => {
  expect(summarize(yearly(), [a, b], today, ctx)).toEqual({ kind: "text", text: "$150.00" });
});

test("formula: the Group summary setting picks avg, min, max, count or nothing", () => {
  expect(summarize(yearly({ summary: "avg" }), [a, b], today, ctx)).toEqual({ kind: "text", text: "$75.00" });
  expect(summarize(yearly({ summary: "min" }), [a, b], today, ctx)).toEqual({ kind: "text", text: "$30.00" });
  expect(summarize(yearly({ summary: "max" }), [a, b], today, ctx)).toEqual({ kind: "text", text: "$120.00" });
  expect(summarize(yearly({ summary: "count" }), [a, b], today, ctx)).toEqual({ kind: "text", text: "2" });
  expect(summarize(yearly({ summary: "none" }), [a, b], today, ctx)).toBeNull();
});

test("formula: text results and errors have no summary; dates show earliest to latest", () => {
  const label = makeColumn({ id: "l", type: "formula", settings: { expression: 'IF({cost} > 5, "High", "Low")' } });
  expect(summarize(label, [a, b], today, ctx)).toBeNull();
  const broken = makeColumn({ id: "x", type: "formula", settings: { expression: "{cost} / 0" } });
  expect(summarize(broken, [a, b], today, ctx)).toBeNull();
  const due = makeColumn({ id: "d", type: "date", title: "Due" });
  const later = makeColumn({ id: "f", type: "formula", settings: { expression: "{d} + 7" } });
  const items = [makeItem({ values: { d: { date: "2026-11-03" } } }), makeItem({ values: { d: { date: "2026-11-13" } } })];
  expect(summarize(later, items, today, { ...ctx, itemColumns: [due, later] })).toEqual({ kind: "text", text: "Nov 10 – Nov 20" });
});

test("rollup: a sum is summed across the group with the source's unit; items without subitems add nothing", () => {
  expect(summarize(rollup("sum"), [a, b, c], today, ctx)).toEqual({ kind: "text", text: "15 h" });
  expect(summarize(rollup("sum"), [c], today, ctx)).toBeNull();
});

test("rollup: avg, min and max keep their function across the group; count and days add up", () => {
  expect(summarize(rollup("avg"), [a, b], today, ctx)).toEqual({ kind: "text", text: "6 h" });
  expect(summarize(rollup("min"), [a, b], today, ctx)).toEqual({ kind: "text", text: "2 h" });
  expect(summarize(rollup("max"), [a, b], today, ctx)).toEqual({ kind: "text", text: "9 h" });
  expect(summarize(rollup("count"), [a, b], today, ctx)).toEqual({ kind: "text", text: "3" });
  expect(summarize(rollup("days", "s"), [a, b], today, ctx)).toEqual({ kind: "text", text: "17 days" });
  expect(summarize(rollup("max", "h", { summary: "sum" }), [a, b], today, ctx)).toEqual({ kind: "text", text: "13 h" });
});

test("rollup: a span shows the group's earliest start to its latest end", () => {
  expect(summarize(rollup("span", "s"), [a, b, c], today, ctx)).toEqual({ kind: "text", text: "Nov 2 – Nov 20" });
});
