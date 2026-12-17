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
