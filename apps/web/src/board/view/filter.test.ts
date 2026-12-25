import { expect, test } from "vitest";
import { makeColumn, makeItem } from "@/test/fixtures";
import { filterableColumns, matchesFilters, matchesPeople, matchesRule, needsValue, newRule, operatorsFor, withOp, type FilterContext } from "./filter";
import type { FilterRule } from "./types";

const status = makeColumn({ id: "st", type: "status" });
const channel = makeColumn({ id: "dd", type: "dropdown" });
const owner = makeColumn({ id: "own", type: "people" });
const reviewer = makeColumn({ id: "rev", type: "people" });
const due = makeColumn({ id: "due", type: "date" });
const est = makeColumn({ id: "n", type: "numbers" });
const notes = makeColumn({ id: "t", type: "text" });
const site = makeColumn({ id: "url", type: "link" });
const ok = makeColumn({ id: "ok", type: "checkbox" });
const columns = [status, channel, owner, reviewer, due, est, notes, site, ok];
const ctx: FilterContext = { columns, today: "2026-11-14", isDone: (item) => item.values.st === "done" };
const match = (values: Record<string, unknown>, rule: FilterRule) => matchesRule(makeItem({ values }), rule, ctx);

test("operators depend on the column type", () => {
  expect(operatorsFor("status")).toEqual(["is", "is_not", "empty"]);
  expect(operatorsFor("priority")).toEqual(["is", "is_not", "empty"]);
  expect(operatorsFor("dropdown")).toEqual(["is", "is_not", "empty"]);
  expect(operatorsFor("people")).toEqual(["includes", "empty"]);
  expect(operatorsFor("date")).toEqual(["overdue", "today", "this_week", "before", "after", "empty"]);
  expect(operatorsFor("numbers")).toEqual(["eq", "neq", "gt", "lt", "empty"]);
  expect(operatorsFor("text")).toEqual(["contains", "empty"]);
  expect(operatorsFor("email")).toEqual(["contains", "empty"]);
  expect(operatorsFor("checkbox")).toEqual(["checked", "unchecked"]);
  expect(operatorsFor("progress")).toEqual([]);
  expect(filterableColumns([...columns, makeColumn({ type: "item_id" })])).toEqual(columns);
});

test("label types: is, is not, is empty", () => {
  expect(match({ st: "a" }, { columnId: "st", op: "is", value: ["a", "b"] })).toBe(true);
  expect(match({ st: "c" }, { columnId: "st", op: "is", value: ["a", "b"] })).toBe(false);
  expect(match({ st: "c" }, { columnId: "st", op: "is_not", value: ["a"] })).toBe(true);
  expect(match({}, { columnId: "st", op: "is_not", value: ["a"] })).toBe(true);
  expect(match({ st: "a" }, { columnId: "st", op: "is_not", value: ["a"] })).toBe(false);
  expect(match({}, { columnId: "st", op: "empty" })).toBe(true);
  expect(match({ dd: ["x", "y"] }, { columnId: "dd", op: "is", value: ["y"] })).toBe(true);
  expect(match({ dd: [] }, { columnId: "dd", op: "empty" })).toBe(true);
});

test("people: includes any of the picked people, is empty", () => {
  expect(match({ own: ["u1", "u2"] }, { columnId: "own", op: "includes", value: ["u2"] })).toBe(true);
  expect(match({ own: ["u1"] }, { columnId: "own", op: "includes", value: ["u3"] })).toBe(false);
  expect(match({}, { columnId: "own", op: "empty" })).toBe(true);
  expect(match({ own: ["u1"] }, { columnId: "own", op: "empty" })).toBe(false);
});

test("dates: overdue, today, this week, before, after, is empty", () => {
  expect(match({ due: { date: "2026-11-13" } }, { columnId: "due", op: "overdue" })).toBe(true);
  expect(match({ due: { date: "2026-11-13" }, st: "done" }, { columnId: "due", op: "overdue" })).toBe(false);
  expect(match({ due: { date: "2026-11-14" } }, { columnId: "due", op: "overdue" })).toBe(false);
  expect(match({ due: { date: "2026-11-14", time: "09:00" } }, { columnId: "due", op: "today" })).toBe(true);
  expect(match({ due: { date: "2026-11-09" } }, { columnId: "due", op: "this_week" })).toBe(true);
  expect(match({ due: { date: "2026-11-16" } }, { columnId: "due", op: "this_week" })).toBe(false);
  expect(match({ due: { date: "2026-11-01" } }, { columnId: "due", op: "before", value: "2026-11-02" })).toBe(true);
  expect(match({ due: { date: "2026-11-02" } }, { columnId: "due", op: "after", value: "2026-11-02" })).toBe(false);
  expect(match({ due: { date: "2026-11-03" } }, { columnId: "due", op: "after", value: "2026-11-02" })).toBe(true);
  expect(match({}, { columnId: "due", op: "today" })).toBe(false);
  expect(match({}, { columnId: "due", op: "empty" })).toBe(true);
});

test("numbers: =, ≠, >, <, is empty; an empty cell matches no comparison", () => {
  expect(match({ n: 3 }, { columnId: "n", op: "eq", value: 3 })).toBe(true);
  expect(match({ n: 3 }, { columnId: "n", op: "neq", value: 3 })).toBe(false);
  expect(match({ n: 5 }, { columnId: "n", op: "gt", value: 3 })).toBe(true);
  expect(match({ n: 5 }, { columnId: "n", op: "lt", value: 3 })).toBe(false);
  expect(match({}, { columnId: "n", op: "neq", value: 3 })).toBe(false);
  expect(match({}, { columnId: "n", op: "empty" })).toBe(true);
});

test("text: contains (any case) and is empty; links match their text or URL", () => {
  expect(match({ t: "Launch Plan" }, { columnId: "t", op: "contains", value: "plan" })).toBe(true);
  expect(match({ t: "Launch" }, { columnId: "t", op: "contains", value: "x" })).toBe(false);
  expect(match({ url: { url: "https://example.test", text: "Docs" } }, { columnId: "url", op: "contains", value: "example" })).toBe(true);
  expect(match({ url: { url: "https://example.test", text: "Docs" } }, { columnId: "url", op: "contains", value: "docs" })).toBe(true);
  expect(match({}, { columnId: "t", op: "empty" })).toBe(true);
});

test("goal: is empty and is not empty, on whether a goal is set", () => {
  const goal = makeColumn({ id: "g", type: "goal" });
  const where = (values: Record<string, unknown>, rule: FilterRule) => matchesRule(makeItem({ values }), rule, { ...ctx, columns: [goal] });
  const set = { g: { measure: { kind: "manual", current: 3 }, target: 10 } };
  expect(operatorsFor("goal")).toEqual(["empty", "not_empty"]);
  expect(needsValue("not_empty")).toBe(false);
  expect(where({}, { columnId: "g", op: "empty" })).toBe(true);
  expect(where(set, { columnId: "g", op: "empty" })).toBe(false);
  expect(where(set, { columnId: "g", op: "not_empty" })).toBe(true);
  expect(where({}, { columnId: "g", op: "not_empty" })).toBe(false);
});

test("location: contains matches the address, and is empty", () => {
  const venue = makeColumn({ id: "loc", type: "location" });
  const where = (values: Record<string, unknown>, rule: FilterRule) => matchesRule(makeItem({ values }), rule, { ...ctx, columns: [venue] });
  expect(operatorsFor("location")).toEqual(["contains", "empty"]);
  expect(where({ loc: { address: "Lisbon, Portugal" } }, { columnId: "loc", op: "contains", value: "lisbon" })).toBe(true);
  expect(where({ loc: { address: "Lisbon, Portugal" } }, { columnId: "loc", op: "contains", value: "porto" })).toBe(false);
  expect(where({}, { columnId: "loc", op: "empty" })).toBe(true);
});

test("checkbox: is checked, is not checked", () => {
  expect(match({ ok: true }, { columnId: "ok", op: "checked" })).toBe(true);
  expect(match({}, { columnId: "ok", op: "checked" })).toBe(false);
  expect(match({}, { columnId: "ok", op: "unchecked" })).toBe(true);
  expect(match({ ok: false }, { columnId: "ok", op: "unchecked" })).toBe(true);
});

test("rules for deleted columns, wrong operators or without a value yet hide nothing", () => {
  expect(match({}, { columnId: "gone", op: "is", value: ["a"] })).toBe(true);
  expect(match({ st: "a" }, { columnId: "st", op: "gt", value: 1 })).toBe(true);
  expect(match({ st: "a" }, { columnId: "st", op: "is", value: [] })).toBe(true);
  expect(match({ t: "x" }, { columnId: "t", op: "contains", value: "" })).toBe(true);
  expect(match({ due: { date: "2026-11-01" } }, { columnId: "due", op: "before" })).toBe(true);
});

test("all rules must match (AND)", () => {
  const item = makeItem({ values: { st: "a", n: 5 } });
  expect(matchesFilters(item, [{ columnId: "st", op: "is", value: ["a"] }, { columnId: "n", op: "gt", value: 3 }], ctx)).toBe(true);
  expect(matchesFilters(item, [{ columnId: "st", op: "is", value: ["a"] }, { columnId: "n", op: "lt", value: 3 }], ctx)).toBe(false);
  expect(matchesFilters(item, [], ctx)).toBe(true);
});

test("the person filter matches any People column, and me is the signed-in user", () => {
  const item = makeItem({ values: { own: ["u1"], rev: ["u2"] } });
  expect(matchesPeople(item, [], "u9", columns)).toBe(true);
  expect(matchesPeople(item, ["u2"], "u9", columns)).toBe(true);
  expect(matchesPeople(item, ["me"], "u1", columns)).toBe(true);
  expect(matchesPeople(item, ["me", "u3"], "u9", columns)).toBe(false);
});

test("new rules start with the type's first operator; value-free operators drop the value", () => {
  expect(newRule(due)).toEqual({ columnId: "due", op: "overdue" });
  expect(newRule(status)).toEqual({ columnId: "st", op: "is" });
  expect(withOp({ columnId: "n", op: "gt", value: 3 }, "lt")).toEqual({ columnId: "n", op: "lt", value: 3 });
  expect(withOp({ columnId: "n", op: "gt", value: 3 }, "empty")).toEqual({ columnId: "n", op: "empty" });
  expect(needsValue("before")).toBe(true);
  expect(needsValue("this_week")).toBe(false);
});

test("computed columns filter on their computed value", () => {
  const formula = makeColumn({ id: "f", type: "formula" });
  const rollup = makeColumn({ id: "r", type: "rollup" });
  const created = makeColumn({ id: "cr", type: "created" });
  const updated = makeColumn({ id: "up", type: "last_updated" });
  expect(operatorsFor("formula")).toEqual(["eq", "neq", "gt", "lt", "contains", "before", "after", "empty"]);
  expect(operatorsFor("rollup")).toEqual(["eq", "neq", "gt", "lt", "contains", "before", "after", "empty"]);
  expect(operatorsFor("created")).toEqual(["today", "this_week", "before", "after"]);
  expect(operatorsFor("last_updated")).toEqual(["today", "this_week", "before", "after"]);

  const values: Record<string, unknown> = {
    f: { kind: "number", value: 120 }, r: { kind: "range", from: "2026-11-02", to: "2026-11-20" },
  };
  const cctx: FilterContext = {
    columns: [formula, rollup, created, updated], today: "2026-11-14", isDone: () => false,
    computed: (item, column) => (item.name === "blank" ? null : (values[column.id] ?? { kind: "text", value: "N/A" }) as never),
  };
  const item = makeItem({ createdAt: "2026-11-14T09:00:00", updatedAt: "2026-11-01T09:00:00" });
  const blank = makeItem({ name: "blank" });
  const m = (rule: FilterRule, it = item) => matchesRule(it, rule, cctx);
  expect(m({ columnId: "f", op: "gt", value: 100 })).toBe(true);
  expect(m({ columnId: "f", op: "lt", value: 100 })).toBe(false);
  expect(m({ columnId: "f", op: "contains", value: "12" })).toBe(true);
  expect(m({ columnId: "f", op: "empty" })).toBe(false);
  expect(m({ columnId: "f", op: "empty" }, blank)).toBe(true);
  expect(m({ columnId: "r", op: "after", value: "2026-11-01" })).toBe(true);
  expect(m({ columnId: "r", op: "before", value: "2026-11-01" })).toBe(false);
  expect(m({ columnId: "r", op: "gt", value: 1 })).toBe(false);
  expect(m({ columnId: "cr", op: "today" })).toBe(true);
  expect(m({ columnId: "up", op: "today" })).toBe(false);
  expect(m({ columnId: "up", op: "before", value: "2026-11-05" })).toBe(true);
  expect(m({ columnId: "cr", op: "this_week" })).toBe(true);
});
