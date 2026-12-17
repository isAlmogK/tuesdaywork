import { describe, expect, it } from "vitest";
import { byBoard, dayLabel, formatStandup, mergeStandups, type StandupPart } from "./standup-text";

const line = (name: string, boardName = "Tasks", extra: Partial<{ parentName: string | null; date: string | null }> = {}) =>
  ({ id: name, name, boardId: `b-${boardName}`, boardName, parentName: null, date: null, ...extra });
const part = (p: Partial<StandupPart>): StandupPart =>
  ({ from: "2026-11-30", to: "2026-12-02T10:00:00.000Z", next: "2026-12-07", done: [], planned: [], blocked: [], ...p });

describe("mergeStandups", () => {
  it("joins teams, keeps the earliest window, and lists teams that failed", () => {
    const s = mergeStandups([
      { team: { id: "t1", name: "Ops" }, result: { ok: true, data: part({ done: [{ ...line("A"), doneAt: "x" }], planned: [line("P2", "Tasks", { date: "2026-12-03" })] }) } },
      { team: { id: "t2", name: "Sales" }, result: { ok: true, data: part({ from: "2026-11-25", planned: [line("P1", "Deals", { date: "2026-12-01" })] }) } },
      { team: { id: "t3", name: "Eng" }, result: { ok: false, message: "boom" } },
    ])!;
    expect(s.from).toBe("2026-11-25");
    expect(s.done.map((d) => [d.name, d.teamName])).toEqual([["A", "Ops"]]);
    expect(s.done[0]!.boardId).toBe("b-Tasks"); // a line opens its item on its board
    expect(s.planned.map((p) => p.name)).toEqual(["P1", "P2"]); // by date across teams
    expect(s.failed).toEqual(["Eng"]);
  });
  it("leaves out a team whose plan has ended: My Work already says so", () => {
    const s = mergeStandups([
      { team: { id: "t1", name: "Ops" }, result: { ok: true, data: part({}) } },
      { team: { id: "t2", name: "Old" }, result: { ok: false, code: "plan_required", message: "This team's trial has ended." } },
    ])!;
    expect(s.failed).toEqual([]);
  });
  it("is null when no team answered", () => {
    expect(mergeStandups([{ team: { id: "t", name: "T" }, result: { ok: false, message: "x" } }])).toBeNull();
  });
});

describe("formatStandup", () => {
  const one = (p: Partial<StandupPart>) => mergeStandups([{ team: { id: "t1", name: "Ops" }, result: { ok: true, data: part(p) } }])!;
  it("writes Markdown: a heading per part, each board's name in bold, then its items", () => {
    const text = formatStandup(one({
      done: [{ ...line("Write the press page", "Launch plan"), doneAt: "x" }, { ...line("Wave 2", "Launch plan", { parentName: "Beta invites" }), doneAt: "x" }],
      planned: [line("Load test the export service", "Launch plan", { date: "2026-12-08" })],
      blocked: [line("Pricing page copy", "Website")],
    }), false);
    expect(text).toBe([
      "## Done (since Mon, Nov 30)", "**Launch plan**", "- Write the press page", "- Beta invites › Wave 2", "",
      "## Planned (until Mon, Dec 7)", "**Launch plan**", "- Load test the export service (Tue, Dec 8)", "",
      "## Blocked", "**Website**", "- Pricing page copy",
    ].join("\n"));
  });
  it("says Nothing for empty parts and leaves out an empty Blocked", () => {
    expect(formatStandup(one({}), false)).toBe("## Done (since Mon, Nov 30)\n- Nothing\n\n## Planned (until Mon, Dec 7)\n- Nothing");
  });
  it("puts a blank line between boards (a bold line right after a list would join its last item) and names teams", () => {
    const s = one({ planned: [line("a", "X"), line("b", "Y"), line("Child", "X", { parentName: "Parent" })] });
    expect(formatStandup(s, true)).toContain("**Ops / X**\n- a\n- Parent › Child\n\n**Ops / Y**\n- b");
  });
  it("dates only the planned items", () => {
    const text = formatStandup(one({ done: [{ ...line("Shipped", "Tasks", { date: "2026-12-01" }), doneAt: "x" }], blocked: [line("Waiting", "Tasks", { date: "2026-12-02" })] }), false);
    expect(text.split("\n")).toContain("- Shipped");
    expect(text.split("\n")).toContain("- Waiting");
  });
});

describe("byBoard and dayLabel", () => {
  it("groups lines by board in first-seen order", () => {
    const s = mergeStandups([{ team: { id: "t1", name: "Ops" }, result: { ok: true, data: part({ planned: [line("a", "X"), line("b", "Y"), line("c", "X")] }) } }])!;
    expect(byBoard(s.planned, false).map((g) => [g.board, g.lines.map((l) => l.name)])).toEqual([["X", ["a", "c"]], ["Y", ["b"]]]);
    expect(byBoard(s.planned, true)[0]!.board).toBe("Ops / X");
  });
  it("labels a day", () => expect(dayLabel("2026-11-30")).toBe("Mon, Nov 30"));
});
