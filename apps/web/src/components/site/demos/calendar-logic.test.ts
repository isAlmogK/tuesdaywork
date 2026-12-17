import { expect, test } from "vitest";
import { finalState, stateAt } from "./script";
import { CAL_DAYS, CAL_INITIAL, CAL_ITEMS, CAL_MOVE, CAL_STEPS, cellOf, dayOf, dueLabel, moveOffset } from "./calendar-logic";

test("the calendar demo ends with the chip on its new day, the Due date changed and the sync shown", () => {
  const end = finalState(CAL_INITIAL, CAL_STEPS);
  expect(end).toEqual({ lifted: false, moved: true, dropped: true, synced: true });
  const moved = CAL_ITEMS.find((i) => i.name === CAL_MOVE.item)!;
  expect(dueLabel(dayOf(moved, end))).toBe("Dec 4");
  // Only the dragged item's date changes.
  for (const i of CAL_ITEMS.filter((x) => x !== moved)) expect(dayOf(i, end)).toBe(i.day);
});

test("the chip lifts, travels and drops before the Due cell changes, and the sync comes last", () => {
  expect(stateAt(CAL_INITIAL, CAL_STEPS, 700)).toEqual({ lifted: true, moved: false, dropped: false, synced: false });
  expect(stateAt(CAL_INITIAL, CAL_STEPS, 1000)).toEqual({ lifted: true, moved: true, dropped: false, synced: false });
  expect(stateAt(CAL_INITIAL, CAL_STEPS, 1700)).toEqual({ lifted: false, moved: true, dropped: true, synced: false });
  const moved = CAL_ITEMS.find((i) => i.name === CAL_MOVE.item)!;
  expect(dueLabel(dayOf(moved, stateAt(CAL_INITIAL, CAL_STEPS, 1500)))).toBe("Dec 2");
  const last = Math.max(...CAL_STEPS.map((s) => s.at));
  expect(stateAt(CAL_INITIAL, CAL_STEPS, last - 1).synced).toBe(false);
});

test("the chip moves to a later day, and lands in that day's cell", () => {
  const moved = CAL_ITEMS.find((i) => i.name === CAL_MOVE.item)!;
  expect(CAL_MOVE.to).toBeGreaterThan(moved.day);
  const { dx, dy } = moveOffset();
  const from = cellOf(moved.day);
  const landed = { col: from.col + dx, row: from.row + dy };
  expect(CAL_DAYS[landed.row * 7 + landed.col]).toEqual({ day: CAL_MOVE.to, inMonth: true });
  // Every item sits on its own December day in the grid.
  for (const i of CAL_ITEMS) {
    const c = cellOf(i.day);
    expect(CAL_DAYS[c.row * 7 + c.col], i.name).toEqual({ day: i.day, inMonth: true });
  }
});

test("the month grid runs Monday Nov 30 to Sunday Jan 3", () => {
  expect(CAL_DAYS).toHaveLength(35);
  expect(CAL_DAYS[0]).toEqual({ day: 30, inMonth: false });
  expect(CAL_DAYS.filter((d) => d.inMonth)).toHaveLength(31);
  expect(CAL_DAYS[34]).toEqual({ day: 3, inMonth: false });
  // December 1, 2026 is a Tuesday: the grid's second column.
  expect(new Date(Date.UTC(2026, 11, 1)).getUTCDay()).toBe(2);
});
