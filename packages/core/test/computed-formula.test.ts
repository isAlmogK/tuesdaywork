import { describe, expect, test } from "vitest";
import { type FValue, FormulaError, type Ref, evaluate, formulaRefs, parseFormula, rewriteRefs } from "../src/computed/formula.ts";

const values: Record<string, FValue> = {
  cost: 10, empty: null, name: "Pro plan", start: { date: "2026-01-01" }, end: { date: "2026-01-10" }, yes: true,
};
const env = {
  today: "2026-12-01",
  ref(r: Ref): FValue {
    if (r.name === "tl") {
      if (r.part === "start") return values.start!;
      if (r.part === "end") return values.end!;
      return null;
    }
    if (r.name === "blank") return null;
    if (!(r.name in values)) throw new FormulaError(`No column ${r.name}`);
    return values[r.name]!;
  },
};
function run(expr: string): FValue {
  const parsed = parseFormula(expr);
  if (!parsed.ok) throw new Error(parsed.error);
  return evaluate(parsed.ast, env);
}
const parseError = (expr: string) => {
  const parsed = parseFormula(expr);
  return parsed.ok ? null : parsed.error;
};

describe("arithmetic", () => {
  test("precedence and grouping", () => {
    expect(run("1 + 2 * 3")).toBe(7);
    expect(run("(1 + 2) * 3")).toBe(9);
    expect(run("-2 * 3")).toBe(-6);
    expect(run("10 / 4 - 1")).toBe(1.5);
    expect(run(".5 + 1")).toBe(1.5);
  });
  test("an empty value counts as 0", () => {
    expect(run("{empty} * 12")).toBe(0);
    expect(run("{cost} + {empty}")).toBe(10);
  });
  test("division by zero and text in arithmetic are errors", () => {
    expect(() => run("{cost} / 0")).toThrow(FormulaError);
    expect(() => run('"a" * 2')).toThrow(FormulaError);
  });
  test("numeric text is a number", () => {
    expect(run('"4" * 2')).toBe(8);
  });
  test("dates move by days and subtract to days", () => {
    expect(run("{tl#end} + 1")).toEqual({ date: "2026-01-11" });
    expect(run("{tl#start} - 1")).toEqual({ date: "2025-12-31" });
    expect(run("{tl#end} - {tl#start}")).toBe(9);
  });
});

describe("text and logic", () => {
  test("strings, quotes and joining", () => {
    expect(run('"say ""hi"""')).toBe('say "hi"');
    expect(run('{name} & " / " & {cost}')).toBe("Pro plan / 10");
    expect(run('CONCATENATE("a", 1, TRUE)')).toBe("a1TRUE");
  });
  test("comparisons", () => {
    expect(run("{cost} > 5")).toBe(true);
    expect(run("{cost} = 10")).toBe(true);
    expect(run("{cost} <> 10")).toBe(false);
    expect(run("{cost} != 9")).toBe(true);
    expect(run('{name} = "pro PLAN"')).toBe(true);
    expect(run("{tl#start} < {tl#end}")).toBe(true);
    expect(run("{tl#end} <= {tl#start}")).toBe(false);
  });
  test("IF, AND, OR, NOT", () => {
    expect(run('IF({cost} > 5, "big", "small")')).toBe("big");
    expect(run("IF(FALSE, 1)")).toBeNull();
    expect(run("AND({yes}, {empty})")).toBe(false);
    expect(run("OR({empty}, {cost})")).toBe(true);
    expect(run("NOT({empty})")).toBe(true);
    expect(run("if(true, 1, 2)")).toBe(1);
  });
  test("IF only evaluates the branch it takes", () => {
    expect(run('IF(TRUE, 1, {cost} / 0)')).toBe(1);
  });
});

describe("functions", () => {
  test("DAYS is end minus start", () => {
    expect(run("DAYS({tl#end}, {tl#start})")).toBe(9);
    expect(run('DAYS("2026-03-01", "2026-02-01")')).toBe(28);
    expect(run("DAYS({blank}, {tl#start})")).toBeNull();
  });
  test("the monday Duration formula", () => {
    const expr = 'IF(AND({tl#start}, {tl#end}), DAYS({tl#end}, {tl#start}), "N/A")';
    expect(run(expr)).toBe(9);
    expect(run('IF(AND({blank}, {blank}), DAYS({blank}, {blank}), "N/A")')).toBe("N/A");
  });
  test("TODAY", () => {
    expect(run("TODAY()")).toEqual({ date: "2026-12-01" });
  });
  test("rounding", () => {
    expect(run("ROUND(2.345, 2)")).toBe(2.35);
    expect(run("ROUND(2.5)")).toBe(3);
    expect(run("ROUND(-2.5)")).toBe(-3);
    expect(run("ROUNDUP(2.31, 1)")).toBe(2.4);
    expect(run("ROUNDDOWN(-2.39, 1)")).toBe(-2.3);
    expect(run("ROUND(1234, -2)")).toBe(1200);
  });
  test("ABS, MIN, MAX, SUM, AVERAGE", () => {
    expect(run("ABS(-3)")).toBe(3);
    expect(run("MIN(4, {empty}, 2)")).toBe(2);
    expect(run("MAX(4, 9, 2)")).toBe(9);
    expect(run("SUM(1, {empty}, 2)")).toBe(3);
    expect(run("AVERAGE(2, {empty}, 4)")).toBe(3);
    expect(run("MIN({empty})")).toBeNull();
  });
  test("floating point noise is trimmed", () => {
    expect(run("0.1 + 0.2")).toBe(0.3);
  });
});

describe("parse errors", () => {
  test("bad syntax", () => {
    expect(parseError("1 +")).toMatch(/end/i);
    expect(parseError("(1 + 2")).toMatch(/\)/);
    expect(parseError("{cost")).toMatch(/}/);
    expect(parseError('"open')).toMatch(/quote/i);
    expect(parseError("FOO(1)")).toMatch(/FOO/);
    expect(parseError("IF(1)")).toMatch(/IF/);
    expect(parseError("1 2")).not.toBeNull();
    expect(parseError("{}")).not.toBeNull();
    expect(parseError("")).not.toBeNull();
  });
  test("limits", () => {
    expect(parseError(`1${" + 1".repeat(500)}`)).toMatch(/2,000/);
    expect(parseError(`${"(".repeat(60)}1${")".repeat(60)}`)).toMatch(/deep/i);
  });
});

describe("references", () => {
  test("formulaRefs lists each reference with its part", () => {
    const parsed = parseFormula("{Cost} * 12 + DAYS({Timeline#End}, {timeline#start})");
    expect(parsed.ok && formulaRefs(parsed.ast)).toEqual([
      { name: "Cost", part: null }, { name: "Timeline", part: "end" }, { name: "timeline", part: "start" },
    ]);
  });
  test("a # that isn't #Start or #End is part of the title", () => {
    const parsed = parseFormula("{Ticket #}");
    expect(parsed.ok && formulaRefs(parsed.ast)).toEqual([{ name: "Ticket #", part: null }]);
  });
  test("rewriteRefs swaps names and keeps parts, leaving strings alone", () => {
    const ids: Record<string, string> = { cost: "c1", timeline: "t1" };
    const map = (name: string) => ids[name.toLowerCase()] ?? { error: `No column "${name}"` };
    expect(rewriteRefs('{Cost} * 12 & "{Cost}"', map)).toEqual({ ok: true, expression: '{c1} * 12 & "{Cost}"' });
    expect(rewriteRefs("DAYS({Timeline#End}, {Timeline#Start})", map)).toEqual({ ok: true, expression: "DAYS({t1#end}, {t1#start})" });
    expect(rewriteRefs("{t1#start}", (n) => (n === "t1" ? "Timeline" : n), "title")).toEqual({ ok: true, expression: "{Timeline#Start}" });
    expect(rewriteRefs("{Nope}", map)).toEqual({ ok: false, error: 'No column "Nope"' });
  });
});
