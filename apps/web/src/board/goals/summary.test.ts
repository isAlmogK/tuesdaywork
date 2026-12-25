import { expect, test } from "vitest";
import { chipKey, goalChips, type SummaryGoal } from "./summary";

const goal = (status: SummaryGoal["status"], more: Partial<SummaryGoal> = {}): SummaryGoal => ({ status, connected: true, due: true, ...more });

test("a goal's chip is its status; without one, whether it has a due date; not set up comes first", () => {
  expect(chipKey(goal("behind"))).toBe("behind");
  expect(chipKey(goal(null, { due: false }))).toBe("no_date");
  expect(chipKey(goal(null))).toBe("no_status");
  expect(chipKey(goal("achieved", { connected: false }))).toBe("not_set_up");
});

test("All, then a chip per status in the status order with its colour, then the ones without a status", () => {
  const chips = goalChips([
    goal(null, { connected: false }), goal("dropped"), goal("achieved"), goal(null, { due: false }), goal("on_track"), goal("achieved"), goal(null),
  ]);
  expect(chips).toEqual([
    { key: "all", label: "All", count: 7, color: null },
    { key: "achieved", label: "Achieved", count: 2, color: "green" },
    { key: "on_track", label: "On track", count: 1, color: "blue" },
    { key: "dropped", label: "Dropped", count: 1, color: "gray" },
    { key: "no_date", label: "No due date", count: 1, color: null },
    { key: "no_status", label: "No status", count: 1, color: null },
    { key: "not_set_up", label: "Not set up", count: 1, color: null },
  ]);
});

test("empty chips are left out, and All is always there", () => {
  expect(goalChips([goal("behind"), goal("overdue")]).map((c) => c.key)).toEqual(["all", "behind", "overdue"]);
  expect(goalChips([])).toEqual([{ key: "all", label: "All", count: 0, color: null }]);
});
