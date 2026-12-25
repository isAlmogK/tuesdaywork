import { expect, test } from "vitest";
import type { BoardGoal } from "@/lib/types";
import { boardGoalColor, boardGoalHref, boardGoalLabel, boardGoalPercent, boardGoalShare, boardGoalsCount } from "./board-goals-text";

const goal = (patch: Partial<BoardGoal> = {}): BoardGoal => ({
  boardId: "b1", boardName: "Goals", itemId: "i1", name: "100K ARR", ratio: 0.416, done: false, status: "on_track", problem: null, ...patch,
});

test("a counting goal links to its item on the board it is on", () => {
  expect(boardGoalHref(goal())).toBe("/boards/b1?item=i1");
});

test("the percent is whole, Done when achieved, and empty when the number can't be worked out", () => {
  expect(boardGoalPercent(goal())).toBe("42%");
  expect(boardGoalPercent(goal({ ratio: 1.4 }))).toBe("100%");
  expect(boardGoalPercent(goal({ done: true, ratio: 1 }))).toBe("Done");
  expect(boardGoalPercent(goal({ ratio: null }))).toBe("");
  expect(boardGoalPercent(goal({ problem: "column_missing", ratio: null }))).toBe("");
});

test("the ring's share follows the percent, full when done and empty with a problem", () => {
  expect(boardGoalShare(goal())).toBe(0.42);
  expect(boardGoalShare(goal({ done: true }))).toBe(1);
  expect(boardGoalShare(goal({ problem: "source_missing", ratio: null }))).toBe(0);
});

test("the ring takes the status colour, and none without a status", () => {
  expect(boardGoalColor(goal())).toBe("blue");
  expect(boardGoalColor(goal({ status: "behind" }))).toBe("orange");
  expect(boardGoalColor(goal({ status: null }))).toBeNull();
});

test("the chip counts several goals, and one goal reads out its name, percent and board", () => {
  expect(boardGoalsCount(3)).toBe("3 goals");
  expect(boardGoalLabel(goal())).toBe("Counts toward 100K ARR, 42%, on Goals");
  expect(boardGoalLabel(goal({ ratio: null }))).toBe("Counts toward 100K ARR, on Goals");
});
