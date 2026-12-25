import { expect, test } from "vitest";
import type { GoalProgress } from "@/lib/types";
import { cardNumber, goalMark, nextTarget, paceText, progressColor } from "./goal-text";

const NO_SOURCE = { boardId: null, boardName: null, groupName: null, columnTitle: null, itemName: null, whereText: null };
const progress = (over: Partial<GoalProgress>): GoalProgress => ({
  itemId: "i", columnId: "c", parentId: null, name: "Goal", kind: "count", current: 10, target: 100, start: 0, ratio: 0.1, done: false,
  unit: null, unitPosition: "right", source: NO_SOURCE, due: "2027-01-31", expected: 0.304, status: "behind", statusAuto: true, problem: null,
  ...over,
});

test("the line under the bar says how far a goal is, and how far it should be by now", () => {
  expect(paceText(progress({ ratio: 0.64, expected: 0.6 }))).toBe("64%, should be 60% by now");
  expect(paceText(progress({ kind: "targets", ratio: 1 / 3, expected: 0.5 }))).toBe("33%, should be 50% by now");
});

test("without a due date, on the first day, or when done, the line is only the percent", () => {
  expect(paceText(progress({ ratio: 0.64, expected: null }))).toBe("64%");
  expect(paceText(progress({ ratio: 0.64, expected: 0.004 }))).toBe("64%");
  expect(paceText(progress({ ratio: 1.2, expected: 0.5, done: true }))).toBe("100%");
  expect(paceText(progress({ ratio: 0.4, expected: 0.5, status: "dropped" }))).toBe("40%");
});

test("a goal with nothing to measure yet has no percent", () => {
  expect(paceText(undefined)).toBeNull();
  expect(paceText(progress({ ratio: null }))).toBeNull();
  expect(paceText(progress({ problem: "source_missing", ratio: null }))).toBeNull();
  expect(paceText(progress({ kind: "item", ratio: 0 }))).toBeNull();
});

test("the bar marks where a goal should be today, except at its very ends, where the mark says nothing", () => {
  expect(goalMark(progress({ expected: 0.6 }))).toBe(0.6);
  expect(goalMark(progress({ expected: 0.01 }))).toBeNull();
  expect(goalMark(progress({ expected: 0.99 }))).toBeNull();
  expect(goalMark(progress({ expected: null }))).toBeNull();
  expect(goalMark(progress({ done: true }))).toBeNull();
  expect(goalMark(progress({ kind: "item" }))).toBeNull();
  expect(goalMark(undefined)).toBeNull();
});

test("the next target is the first one not done, connected or not", () => {
  const targets = [{ id: "a", name: "Sign the lease" }, { id: "b", name: "Pick a partner" }, { id: "c", name: "Open" }];
  const done = new Set(["a"]);
  expect(nextTarget(targets, (id) => done.has(id))).toBe("Pick a partner");
  expect(nextTarget(targets, () => true)).toBeNull();
  expect(nextTarget([], () => false)).toBeNull();
});

test("the progress colour is the status label's, or none", () => {
  expect(progressColor(progress({ status: "on_track" }))).toBe("blue");
  expect(progressColor(progress({ status: null }))).toBeNull();
  expect(progressColor(undefined)).toBeNull();
});

test("a card's number is the figure, then what it is out of", () => {
  expect(cardNumber(progress({ current: 320, target: 500 }))).toEqual({ figure: "320", rest: "of 500" });
  expect(cardNumber(progress({ kind: "sum", current: 18000, target: 100000, unit: "$", unitPosition: "left" }))).toEqual({ figure: "$18,000", rest: "of $100,000" });
  expect(cardNumber(progress({ kind: "targets", current: 1, target: 3 }))).toEqual({ figure: "1", rest: "of 3 targets" });
  expect(cardNumber(progress({ kind: "targets", current: 0, target: 0 }))).toEqual({ figure: "No targets yet", rest: "" });
  expect(cardNumber(progress({ kind: "item", done: true }))).toEqual({ figure: "Done", rest: "" });
  expect(cardNumber(progress({ problem: "source_missing" }))).toEqual({ figure: "–", rest: "" });
  expect(cardNumber(undefined)).toEqual({ figure: "–", rest: "" });
});
