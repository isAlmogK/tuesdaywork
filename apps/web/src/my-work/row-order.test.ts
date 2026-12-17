import { describe, expect, it } from "vitest";
import { byDateThenPriority } from "./row-order";

const row = (name: string, date: string | null, priorityRank: number | null = null) => ({ name, date, priorityRank });

describe("byDateThenPriority", () => {
  it("orders by date, earliest first, with no date last", () => {
    const rows = [row("c", "2026-12-06"), row("d", null), row("a", "2026-12-03"), row("b", "2026-12-05")];
    expect(rows.sort(byDateThenPriority).map((r) => r.name)).toEqual(["a", "b", "c", "d"]);
  });
  it("breaks a tie by priority rank (1 is highest), with no priority last", () => {
    const rows = [row("low", "2026-12-03", 4), row("none", "2026-12-03"), row("critical", "2026-12-03", 1)];
    expect(rows.sort(byDateThenPriority).map((r) => r.name)).toEqual(["critical", "low", "none"]);
  });
  it("then by name", () => {
    const rows = [row("Beta", "2026-12-03", 2), row("alpha", "2026-12-03", 2)];
    expect(rows.sort(byDateThenPriority).map((r) => r.name)).toEqual(["alpha", "Beta"]);
  });
});
