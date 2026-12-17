import { describe, expect, test } from "vitest";
import {
  type CColumn, type CItem, type Scope, checkFormula, checkRollup, displayFormula, formulaValue, parseTimestamp,
  rollupFunctionsFor, rollupValue,
} from "../src/computed/index.ts";

let n = 0;
const col = (p: Partial<CColumn> & { type: string }): CColumn => ({ id: `c${++n}`, title: p.type, scope: "item", settings: {}, ...p });
const item = (values: Record<string, unknown>, p: Partial<CItem> = {}): CItem => ({
  id: `i${++n}`, values, createdAt: "2024-08-27T14:40:10.000Z", updatedAt: "2026-11-30T09:00:00.000Z", ...p,
});

// Subitem columns
const hours = col({ id: "hours", type: "numbers", title: "Hours", scope: "subitem", settings: { unit: "h", unitPosition: "right", decimals: 1 } });
const subTimeline = col({ id: "stl", type: "timeline", title: "Timeline", scope: "subitem" });
const due = col({ id: "due", type: "date", title: "Due", scope: "subitem" });
const owner = col({ id: "own", type: "people", title: "Owner", scope: "subitem" });
const duration = col({ id: "dur", type: "formula", title: "Duration", scope: "subitem", settings: { expression: 'IF(AND({stl#start}, {stl#end}), DAYS({stl#end}, {stl#start}), "N/A")' } });
const subitemColumns = [hours, subTimeline, due, owner, duration];

const parent = item({});
const subs = [
  item({ hours: 2, stl: { from: "2026-01-01", to: "2026-01-03" }, due: { date: "2026-02-01" }, own: ["u1"] }),
  item({ hours: 4.5, stl: { from: "2025-12-20", to: "2025-12-21" }, due: { date: "2026-01-15" } }),
  item({}),
];
const scope = (columns: CColumn[], children: CItem[] = subs): Scope => ({
  columns, subitemColumns, subitemsOf: (id) => (id === parent.id ? children : []), today: "2026-12-01",
});
const rollup = (sourceColumnId: string | undefined, fn: string, children?: CItem[]) => {
  const c = col({ type: "rollup", settings: { sourceColumnId, function: fn } });
  return rollupValue(parent, c, scope([c], children));
};

describe("rollup", () => {
  test("numbers", () => {
    expect(rollup("hours", "sum")).toEqual({ kind: "number", value: 6.5 });
    expect(rollup("hours", "avg")).toEqual({ kind: "number", value: 3.25 });
    expect(rollup("hours", "min")).toEqual({ kind: "number", value: 2 });
    expect(rollup("hours", "max")).toEqual({ kind: "number", value: 4.5 });
    expect(rollup("hours", "count")).toEqual({ kind: "number", value: 2 });
  });
  test("timeline span and days", () => {
    expect(rollup("stl", "span")).toEqual({ kind: "range", from: "2025-12-20", to: "2026-01-03" });
    expect(rollup("stl", "days")).toEqual({ kind: "number", value: 5 });
  });
  test("dates", () => {
    expect(rollup("due", "span")).toEqual({ kind: "range", from: "2026-01-15", to: "2026-02-01" });
    expect(rollup("due", "earliest")).toEqual({ kind: "date", value: "2026-01-15" });
    expect(rollup("due", "latest")).toEqual({ kind: "date", value: "2026-02-01" });
  });
  test("a subitem formula: numbers only, so N/A rows are skipped", () => {
    expect(rollup("dur", "sum")).toEqual({ kind: "number", value: 3 });
    expect(rollup("dur", "count")).toEqual({ kind: "number", value: 3 });
  });
  test("count works on any type", () => {
    expect(rollup("own", "count")).toEqual({ kind: "number", value: 1 });
  });
  test("empty cases", () => {
    expect(rollup("hours", "sum", [])).toBeNull();
    expect(rollup("hours", "count", [])).toBeNull();
    expect(rollup("hours", "count", [item({})])).toEqual({ kind: "number", value: 0 });
    expect(rollup("hours", "sum", [item({})])).toBeNull();
    expect(rollup(undefined, "sum")).toBeNull();
    expect(rollup("deleted", "sum")).toBeNull();
    expect(rollup("hours", "span")).toBeNull();
  });
  test("functions per source type", () => {
    expect(rollupFunctionsFor("numbers")).toEqual(["sum", "avg", "min", "max", "count"]);
    expect(rollupFunctionsFor("timeline")).toEqual(["span", "days", "count"]);
    expect(rollupFunctionsFor("date")).toEqual(["span", "earliest", "latest", "count"]);
    expect(rollupFunctionsFor("people")).toEqual(["count"]);
  });
});

describe("formula values", () => {
  const labels = [{ id: "l1", name: "Monthly", color: "blue" }, { id: "l2", name: "Yearly", color: "green" }];
  const cost = col({ id: "cost", type: "numbers", title: "Cost" });
  const cycle = col({ id: "cyc", type: "status", title: "Billing", settings: { labels } });
  const tags = col({ id: "dd", type: "dropdown", title: "Kind", settings: { options: labels } });
  const paid = col({ id: "paid", type: "checkbox", title: "Paid" });
  const tl = col({ id: "tl", type: "timeline", title: "Timeline" });
  const created = col({ id: "cr", type: "created", title: "Created" });
  const link = col({ id: "ln", type: "link", title: "Site" });
  const total = col({ id: "tot", type: "rollup", title: "Total", settings: { sourceColumnId: "hours", function: "sum" } });
  const span = col({ id: "span", type: "rollup", title: "Span", settings: { sourceColumnId: "stl", function: "span" } });
  const columns = [cost, cycle, tags, paid, tl, created, link, total, span];
  const row = item({ cost: 20, cyc: "l2", dd: ["l1", "l2"], paid: true, tl: { from: "2026-01-01", to: "2026-01-31" }, ln: { url: "https://x.io" } }, { id: parent.id });
  const f = (expression: string, extra: CColumn[] = []) => {
    const c = col({ type: "formula", settings: { expression } });
    return formulaValue(row, c, scope([...columns, ...extra, c]));
  };

  test("reads each type", () => {
    expect(f("{cost} * 12")).toEqual({ kind: "number", value: 240 });
    expect(f("{cyc}")).toEqual({ kind: "text", value: "Yearly" });
    expect(f("{dd}")).toEqual({ kind: "text", value: "Monthly, Yearly" });
    expect(f("{paid}")).toEqual({ kind: "boolean", value: true });
    expect(f("DAYS({tl#end}, {tl#start})")).toEqual({ kind: "number", value: 30 });
    expect(f("{cr}")).toEqual({ kind: "date", value: "2024-08-27" });
    expect(f("{ln}")).toEqual({ kind: "text", value: "https://x.io" });
    expect(f("{tot} * 2")).toEqual({ kind: "number", value: 13 });
    expect(f("{span#start}")).toEqual({ kind: "date", value: "2025-12-20" });
    expect(f('IF({cyc} = "Yearly", {cost} / 12, {cost})')).toEqual({ kind: "number", value: expect.closeTo(1.6667, 3) });
  });
  test("an empty expression is an empty cell", () => {
    expect(f("")).toBeNull();
  });
  test("errors become an error value", () => {
    expect(f("{tl}")).toEqual({ kind: "error", message: expect.stringMatching(/#Start/) });
    expect(f("{gone}")).toEqual({ kind: "error", message: expect.stringMatching(/deleted/) });
    expect(f("{cost} / 0")).toEqual({ kind: "error", message: "Division by zero" });
    expect(f("1 +")).toEqual({ kind: "error", message: expect.any(String) });
  });
  test("formulas can read formulas, up to 10 deep", () => {
    const monthly = col({ id: "m", type: "formula", title: "Monthly", settings: { expression: "{cost} / 2" } });
    expect(f("{m} * 12", [monthly])).toEqual({ kind: "number", value: 120 });
    const chain: CColumn[] = [];
    for (let i = 0; i < 12; i++) chain.push(col({ id: `f${i}`, type: "formula", title: `F${i}`, settings: { expression: i === 0 ? "1" : `{f${i - 1}} + 1` } }));
    expect(f("{f11}", chain)).toEqual({ kind: "error", message: expect.stringMatching(/10/) });
  });
});

describe("checkFormula", () => {
  const cost = col({ id: "cost", type: "numbers", title: "Cost" });
  const tl = col({ id: "tl", type: "timeline", title: "Timeline" });
  const who = col({ id: "who", type: "people", title: "Owner" });
  const sub = col({ id: "sub", type: "numbers", title: "Hours", scope: "subitem" });
  const twin1 = col({ id: "tw1", type: "text", title: "Notes" });
  const twin2 = col({ id: "tw2", type: "text", title: "notes" });
  const a = col({ id: "fa", type: "formula", title: "A", settings: { expression: "{fb} + 1" } });
  const b = col({ id: "fb", type: "formula", title: "B", settings: { expression: "1" } });
  const board = [cost, tl, who, sub, twin1, twin2, a, b];

  test("titles become ids", () => {
    expect(checkFormula("{Cost} * 12", { scope: "item" }, board)).toEqual({ ok: true, expression: "{cost} * 12" });
    expect(checkFormula("DAYS({timeline#End}, {Timeline#Start})", { scope: "item" }, board)).toEqual({ ok: true, expression: "DAYS({tl#end}, {tl#start})" });
    expect(checkFormula("{cost}", { scope: "item" }, board)).toEqual({ ok: true, expression: "{cost}" });
    expect(checkFormula("  ", { scope: "item" }, board)).toEqual({ ok: true, expression: "" });
  });
  test("refuses bad references", () => {
    const err = (e: string, scopeName: "item" | "subitem" = "item") => {
      const r = checkFormula(e, { scope: scopeName }, board);
      return r.ok ? null : r.error;
    };
    expect(err("{Nope}")).toMatch(/No column "Nope"/);
    expect(err("{Notes}")).toMatch(/Two columns/);
    expect(err("{Owner}")).toMatch(/Owner/);
    expect(err("{Timeline}")).toMatch(/#Start/);
    expect(err("{Cost#Start}")).toMatch(/#Start/);
    expect(err("{Hours}")).toMatch(/No column/);
    expect(err("{Cost}", "subitem")).toMatch(/No column/);
    expect(err("1 +")).not.toBeNull();
  });
  test("refuses cycles", () => {
    const r1 = checkFormula("{A}", { id: "fb", scope: "item" }, board);
    expect(r1.ok ? null : r1.error).toMatch(/circular/i);
    const r2 = checkFormula("{B} + 1", { id: "fb", scope: "item" }, board);
    expect(r2.ok ? null : r2.error).toMatch(/circular/i);
    expect(checkFormula("{B} + 1", { id: "fa", scope: "item" }, board).ok).toBe(true);
  });
  test("displayFormula shows titles", () => {
    expect(displayFormula("DAYS({tl#end}, {tl#start}) + {gone}", board)).toBe("DAYS({Timeline#End}, {Timeline#Start}) + {gone}");
  });
});

describe("checkRollup", () => {
  const hoursCol = col({ id: "h", type: "numbers", title: "Hours", scope: "subitem" });
  const itemCol = col({ id: "x", type: "numbers", title: "X" });
  const board = [hoursCol, itemCol];
  test("source and function", () => {
    expect(checkRollup({ function: "sum" }, board)).toBeNull();
    expect(checkRollup({ sourceColumnId: "h", function: "sum" }, board)).toBeNull();
    expect(checkRollup({ sourceColumnId: "h", function: "span" }, board)).toMatch(/span/);
    expect(checkRollup({ sourceColumnId: "x", function: "sum" }, board)).toMatch(/subitem column/);
    expect(checkRollup({ sourceColumnId: "nope", function: "sum" }, board)).toMatch(/subitem column/);
  });
});

describe("parseTimestamp", () => {
  test("accepted formats", () => {
    expect(parseTimestamp("2024-08-27 14:40:10 UTC")).toBe("2024-08-27T14:40:10.000Z");
    expect(parseTimestamp("2024-08-27T14:40:10Z")).toBe("2024-08-27T14:40:10.000Z");
    expect(parseTimestamp("2024-08-27T14:40:10.5+02:00")).toBe("2024-08-27T12:40:10.500Z");
    expect(parseTimestamp("2024-08-27 14:40")).toBe("2024-08-27T14:40:00.000Z");
    expect(parseTimestamp(" 2024-08-27 ")).toBe("2024-08-27T00:00:00.000Z");
  });
  test("refused", () => {
    expect(parseTimestamp("2024-02-30")).toBeNull();
    expect(parseTimestamp("2024-08-27 25:00:00 UTC")).toBeNull();
    expect(parseTimestamp("yesterday")).toBeNull();
    expect(parseTimestamp("")).toBeNull();
  });
});

describe("review fixes", () => {
  test("a chain of formulas that each read the previous one many times stays fast", () => {
    const base = col({ id: "b0", type: "numbers", title: "Base" });
    const chain: CColumn[] = [base];
    for (let i = 1; i <= 9; i++) {
      const prev = chain[i - 1]!.id;
      chain.push(col({ id: `w${i}`, type: "formula", title: `W${i}`, settings: { expression: Array.from({ length: 40 }, () => `{${prev}}`).join(" + ") } }));
    }
    const row = item({ b0: 1 }, { id: parent.id });
    const started = Date.now();
    const value = formulaValue(row, chain.at(-1)!, scope(chain));
    expect(Date.now() - started).toBeLessThan(1000);
    expect(value).toEqual({ kind: "number", value: 40 ** 9 });
  });
  test("#Start / #End on a rollup that isn't a span is an error", () => {
    const total = col({ id: "tot2", type: "rollup", title: "Total", settings: { sourceColumnId: "hours", function: "sum" } });
    const f = col({ type: "formula", settings: { expression: "{tot2#end}" } });
    expect(formulaValue(parent, f, scope([total, f]))).toEqual({ kind: "error", message: expect.stringMatching(/#Start/) });
  });
});
