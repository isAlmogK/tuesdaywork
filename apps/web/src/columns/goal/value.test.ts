import type { GoalProgress } from "@tuesday/core";
import { expect, test } from "vitest";
import { countsGained, goalBarPercent, goalCellText, goalKey, goalSourceText, goalStatusLabel } from "./value";

const NO_SOURCE = { boardId: null, boardName: null, groupName: null, columnTitle: null, itemName: null, whereText: null };
const progress = (over: Partial<GoalProgress>): GoalProgress => ({
  itemId: "i", columnId: "c", parentId: null, name: "Goal", kind: "count", current: 0, target: 1, start: 0, ratio: 0, done: false,
  unit: null, unitPosition: "right", source: NO_SOURCE, due: null, expected: null, status: null, statusAuto: true, problem: null,
  ...over,
});

test("items done and steps read as 'n of total'", () => {
  expect(goalCellText(progress({ kind: "board_done", current: 14, target: 22 }))).toBe("14 of 22");
  expect(goalCellText(progress({ kind: "subitems", current: 2, target: 5 }))).toBe("2 of 5");
});

test("targets read as 'n of total targets', or none yet", () => {
  expect(goalCellText(progress({ kind: "targets", current: 1, target: 2 }))).toBe("1 of 2 targets");
  expect(goalCellText(progress({ kind: "targets", current: 0, target: 1 }))).toBe("0 of 1 target");
  expect(goalCellText(progress({ kind: "targets", current: 0, target: 0 }))).toBe("No targets yet");
});

test("a preview's reading takes the draft's kind", () => {
  const preview = { current: 38400, target: 100000, start: 0, ratio: 0.384, done: false, unit: "$", unitPosition: "left" as const, source: NO_SOURCE, problem: null };
  expect(goalCellText({ ...preview, kind: "sum" })).toBe("$38,400 / $100,000");
  expect(goalCellText({ ...preview, current: 14, target: 22, unit: null, kind: "board_done" })).toBe("14 of 22");
  expect(goalCellText({ ...preview, done: true, kind: "item" })).toBe("Done");
  expect(goalCellText({ ...preview, current: null, problem: "no_status_column", kind: "board_done" })).toBe("No Status column");
});

test("a count reads as 'current / target'", () => {
  expect(goalCellText(progress({ kind: "count", current: 12, target: 100 }))).toBe("12 / 100");
});

test("a count or a sum that starts above 0 reads what was gained; a number sent in keeps its raw numbers", () => {
  expect(goalCellText(progress({ kind: "count", current: 47, target: 59, start: 44 }))).toBe("3 / 15");
  expect(goalCellText(progress({ kind: "sum", current: 34000, target: 130000, start: 30000, unit: "$", unitPosition: "left" }))).toBe("$4,000 / $100,000");
  expect(goalCellText(progress({ kind: "manual", current: 47, target: 59, start: 44 }))).toBe("47 / 59");
  expect(countsGained({ kind: "count", start: 0 })).toBe(false);
  expect(countsGained({ kind: "count" })).toBe(false);
  // A number to bring down reads as it is.
  expect(countsGained({ kind: "count", start: 40, target: 10 })).toBe(false);
  expect(goalCellText({ kind: "count", current: 30, target: 10, start: 40, done: false, unit: null, unitPosition: "right", source: { boardId: null, boardName: null, groupName: null, columnTitle: null, itemName: null, whereText: null }, problem: null })).toBe("30 / 10");
});

test("a sum carries its unit on either side, with thousands separators", () => {
  expect(goalCellText(progress({ kind: "sum", current: 4200, target: 10000, unit: "$", unitPosition: "left" }))).toBe("$4,200 / $10,000");
  expect(goalCellText(progress({ kind: "sum", current: 12, target: 40, unit: "h", unitPosition: "right" }))).toBe("12 h / 40 h");
  expect(goalCellText(progress({ kind: "manual", current: 3, target: 10, unit: "km" }))).toBe("3 km / 10 km");
});

test("one item reads Done or Not done", () => {
  expect(goalCellText(progress({ kind: "item", current: 1, target: 1, done: true }))).toBe("Done");
  expect(goalCellText(progress({ kind: "item", current: 0, target: 1, done: false }))).toBe("Not done");
});

test("a problem reads as what is gone", () => {
  expect(goalCellText(progress({ kind: "count", current: null, problem: "source_missing" }))).toBe("Board deleted");
  expect(goalCellText(progress({ kind: "board_done", current: null, problem: "no_status_column", source: { ...NO_SOURCE, boardName: "Book" } }))).toBe("No Status column");
  expect(goalCellText(progress({ kind: "sum", current: null, problem: "column_missing", source: { ...NO_SOURCE, boardName: "Pipeline" } }))).toBe("Column deleted");
  expect(goalCellText(progress({ kind: "count", current: null, problem: "source_missing", source: { ...NO_SOURCE, boardName: "Leads" } }))).toBe("Group deleted");
  expect(goalCellText(progress({ kind: "item", current: null, problem: "source_missing" }))).toBe("Item deleted");
});

test("the source names the board, group, filter and column", () => {
  expect(goalSourceText(progress({ kind: "count", source: { ...NO_SOURCE, boardName: "New sign-ups", whereText: "Status is Customer" } }))).toBe("New sign-ups · Status is Customer");
  expect(goalSourceText(progress({ kind: "board_done", source: { ...NO_SOURCE, boardName: "Book" } }))).toBe("Book · items done");
  expect(goalSourceText(progress({ kind: "sum", source: { ...NO_SOURCE, boardName: "Pipeline", groupName: "Won", columnTitle: "Deal value" } }))).toBe("Pipeline · Won · sum of Deal value");
  expect(goalSourceText(progress({ kind: "item", source: { ...NO_SOURCE, boardName: "Launch", itemName: "Launch day" } }))).toBe("Launch day");
  expect(goalSourceText(progress({ kind: "count", source: { ...NO_SOURCE, boardName: "Leads" } }))).toBe("Leads · all items");
  expect(goalSourceText(progress({ kind: "subitems" }))).toBe("Its own steps");
  expect(goalSourceText(progress({ kind: "targets" }))).toBe("Its own targets");
  expect(goalSourceText(progress({ kind: "manual" }))).toBe("A number you update");
  expect(goalSourceText(progress({ kind: "count", problem: "source_missing" }))).toBe("");
});

test("the bar's fill clamps to 0 through 100 and is 0 without a ratio", () => {
  expect(goalBarPercent(null)).toBe(0);
  expect(goalBarPercent(-0.2)).toBe(0);
  expect(goalBarPercent(0.456)).toBe(46);
  expect(goalBarPercent(1.7)).toBe(100);
});

test("each status has its word and its soft colour", () => {
  expect(goalStatusLabel("on_track")).toEqual({ text: "On track", color: "blue" });
  expect(goalStatusLabel("behind")).toEqual({ text: "Behind", color: "orange" });
  expect(goalStatusLabel("overdue")).toEqual({ text: "Overdue", color: "red" });
  expect(goalStatusLabel("achieved")).toEqual({ text: "Achieved", color: "green" });
  expect(goalStatusLabel("dropped")).toEqual({ text: "Dropped", color: "gray" });
  expect(goalStatusLabel(null)).toBeNull();
});

test("progress is keyed by item and column", () => {
  expect(goalKey("item-1", "col-2")).toBe("item-1:col-2");
});
