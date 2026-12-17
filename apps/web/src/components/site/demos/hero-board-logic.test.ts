import { expect, test } from "vitest";
import { finalState, stateAt } from "./script";
import { HERO_INITIAL, HERO_STEPS, cycleRow } from "./hero-board-logic";

test("the hero board starts empty, the prompt comes first, then five rows type in", () => {
  expect(HERO_INITIAL.rows.every((r) => r.typed === 0)).toBe(true);
  expect(stateAt(HERO_INITIAL, HERO_STEPS, 400).prompt).toBe(true);
  const mid = stateAt(HERO_INITIAL, HERO_STEPS, 2600);
  expect(mid.rows.filter((r) => r.typed > 0).length).toBeGreaterThan(0);
});

test("it ends with every row typed: two In Progress, one Done, two To Do", () => {
  const end = finalState(HERO_INITIAL, HERO_STEPS);
  expect(end.rows).toHaveLength(5);
  expect(end.rows.every((r) => r.typed === r.name.length)).toBe(true);
  expect(end.rows.map((r) => r.status)).toEqual(["In Progress", "Done", "In Progress", "To Do", "To Do"]);
});

test("after the story, clicking a status cycles it, and To Do becomes In Progress", () => {
  const end = finalState(HERO_INITIAL, HERO_STEPS);
  expect(cycleRow(end, 3).rows[3]!.status).toBe("In Progress");
  expect(cycleRow(end, 1).rows[1]!.status).toBe("Stuck");
});

test("no step lands after 7.5 seconds", () => {
  expect(Math.max(...HERO_STEPS.map((s) => s.at))).toBeLessThanOrEqual(7500);
});
