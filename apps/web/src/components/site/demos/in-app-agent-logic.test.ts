import { expect, test } from "vitest";
import { finalState, stateAt } from "./script";
import {
  IN_APP_INITIAL, IN_APP_NEXT_WEEK, IN_APP_PLAN, IN_APP_ROWS, IN_APP_STEPS, IN_APP_TODAY, rowAt, shortDate, toggleApply,
} from "./in-app-agent-logic";

test("the in-app agent demo ends with the ask, the three-line plan and the plan applied", () => {
  expect(finalState(IN_APP_INITIAL, IN_APP_STEPS)).toEqual({
    asked: true, replied: true, lines: 3, offered: true, pressed: false, applied: true, clicked: false,
  });
  expect(IN_APP_PLAN).toHaveLength(3);
});

test("it starts empty, then ask, reply, each plan line, Apply, the press and the change, in that order", () => {
  expect(IN_APP_INITIAL).toEqual({ asked: false, replied: false, lines: 0, offered: false, pressed: false, applied: false, clicked: false });
  const at = (ms: number) => stateAt(IN_APP_INITIAL, IN_APP_STEPS, ms);
  const firstTime = (pred: (s: ReturnType<typeof at>) => boolean) => {
    for (let ms = 0; ms <= 10_000; ms += 50) if (pred(at(ms))) return ms;
    throw new Error("never");
  };
  const times = [
    firstTime((s) => s.asked),
    firstTime((s) => s.replied),
    firstTime((s) => s.lines === 1),
    firstTime((s) => s.lines === 2),
    firstTime((s) => s.lines === 3),
    firstTime((s) => s.offered),
    firstTime((s) => s.pressed),
    firstTime((s) => s.applied),
  ];
  expect([...times].sort((a, b) => a - b)).toEqual(times);
  expect(new Set(times).size).toBe(times.length);
  // Nothing on the board changes before Apply is pressed.
  expect(at(times[6]! - 1).applied).toBe(false);
});

test("Apply changes three date cells and one Owner cell, and nothing else", () => {
  const changed = IN_APP_ROWS.flatMap((r) => {
    const after = rowAt(r, true);
    return [
      ...(after.due !== r.due ? [`due:${r.name}`] : []),
      ...(after.owner !== r.owner ? [`owner:${r.name}`] : []),
      ...(after.name !== r.name || after.status !== r.status ? [`other:${r.name}`] : []),
    ];
  });
  expect(changed.filter((c) => c.startsWith("due:"))).toHaveLength(3);
  expect(changed.filter((c) => c.startsWith("owner:"))).toEqual(["owner:Record the onboarding video"]);
  expect(changed.filter((c) => c.startsWith("other:"))).toEqual([]);
  for (const r of IN_APP_ROWS) expect(rowAt(r, false)).toEqual(r);
});

test("the plan does what was asked: what's late moves into next week, and Priya has less", () => {
  const late = IN_APP_ROWS.filter((r) => r.due < IN_APP_TODAY);
  expect(late).toHaveLength(3);
  for (const r of late) {
    const due = rowAt(r, true).due;
    expect(due >= IN_APP_NEXT_WEEK.from && due <= IN_APP_NEXT_WEEK.to, r.name).toBe(true);
  }
  // Items that weren't late keep their dates.
  for (const r of IN_APP_ROWS.filter((x) => x.due >= IN_APP_TODAY)) expect(rowAt(r, true).due).toBe(r.due);
  const priya = (applied: boolean) => IN_APP_ROWS.filter((r) => rowAt(r, applied).owner === "Priya").length;
  expect(priya(true)).toBe(priya(false) - 1);
});

test("each plan line names its item and the new date the board will show", () => {
  expect(IN_APP_PLAN).toEqual([
    { item: "Finalize pricing page copy", change: "Nov 30" },
    { item: "Load test the export service", change: "Dec 1" },
    { item: "Record the onboarding video", change: "Dec 2, Maya takes it" },
  ]);
  expect(shortDate("2026-11-24")).toBe("Nov 24");
  expect(shortDate("2026-12-01")).toBe("Dec 1");
});

test("after the story, a click undoes the plan and another applies it again", () => {
  const end = finalState(IN_APP_INITIAL, IN_APP_STEPS);
  const undone = toggleApply(end);
  expect(undone).toMatchObject({ applied: false, clicked: true });
  expect(toggleApply(undone)).toMatchObject({ applied: true, clicked: true });
});
