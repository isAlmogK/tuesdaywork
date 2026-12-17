import { expect, test } from "vitest";
import { barGeometry, draggedValue, drawnRange, hitArea, nameFits, sameRange, snapDays, timelineValue } from "./bars";

test("a row's value: a valid range (ends in order), else none", () => {
  expect(timelineValue({ from: "2026-11-25", to: "2026-11-27" })).toEqual({ from: "2026-11-25", to: "2026-11-27" });
  expect(timelineValue({ from: "2026-11-27", to: "2026-11-25" })).toEqual({ from: "2026-11-25", to: "2026-11-27" });
  expect(timelineValue({ from: "2026-11-25" })).toBeNull();
  expect(timelineValue({ from: "soon", to: "later" })).toBeNull();
  expect(timelineValue(null)).toBeNull();
  expect(timelineValue("2026-11-25")).toBeNull();
});

test("a bar starts at its first day and covers every day, both ends included", () => {
  const value = { from: "2026-11-25", to: "2026-11-27" };
  expect(barGeometry(value, "2026-11-23", "day")).toEqual({ left: 80, width: 120 });
  expect(barGeometry(value, "2026-11-23", "week")).toEqual({ left: 32, width: 48 });
  expect(barGeometry({ from: "2026-11-23", to: "2026-11-23" }, "2026-11-23", "month")).toEqual({ left: 0, width: 4 });
});

test("the name goes inside the bar only when it fits", () => {
  expect(nameFits("Plan", 120)).toBe(true);
  expect(nameFits("Write the launch post", 48)).toBe(false);
  expect(nameFits("Write the launch post", 400)).toBe(true);
});

test("a drag snaps to whole days", () => {
  expect(snapDays(0, "day")).toBe(0);
  expect(snapDays(19, "day")).toBe(0);
  expect(snapDays(21, "day")).toBe(1);
  expect(snapDays(-3, "day")).toBe(0);
  expect(snapDays(-45, "day")).toBe(-1);
  expect(snapDays(30, "week")).toBe(2);
  expect(snapDays(-33, "month")).toBe(-8);
});

test("moving keeps the length; resizing moves one end and never lets to fall before from", () => {
  const value = { from: "2026-11-25", to: "2026-11-27" };
  expect(draggedValue(value, "move", 3)).toEqual({ from: "2026-11-28", to: "2026-11-30" });
  expect(draggedValue(value, "move", -25)).toEqual({ from: "2026-10-31", to: "2026-11-02" });
  expect(draggedValue(value, "from", -2)).toEqual({ from: "2026-11-23", to: "2026-11-27" });
  expect(draggedValue(value, "to", 4)).toEqual({ from: "2026-11-25", to: "2026-12-01" });
  // Past the other end, the range shrinks to that one day.
  expect(draggedValue(value, "to", -5)).toEqual({ from: "2026-11-25", to: "2026-11-25" });
  expect(draggedValue(value, "from", 9)).toEqual({ from: "2026-11-27", to: "2026-11-27" });
  expect(draggedValue(value, "move", 0)).toEqual(value);
});

test("drawing across an empty row makes a range in either direction", () => {
  expect(drawnRange("2026-11-30", "2026-11-27")).toEqual({ from: "2026-11-27", to: "2026-11-30" });
  expect(drawnRange("2026-11-27", "2026-11-30")).toEqual({ from: "2026-11-27", to: "2026-11-30" });
  expect(drawnRange("2026-11-27", "2026-11-27")).toEqual({ from: "2026-11-27", to: "2026-11-27" });
});

test("sameRange tells a drag that changed nothing", () => {
  expect(sameRange({ from: "2026-11-25", to: "2026-11-27" }, { from: "2026-11-25", to: "2026-11-27" })).toBe(true);
  expect(sameRange({ from: "2026-11-25", to: "2026-11-27" }, { from: "2026-11-25", to: "2026-11-28" })).toBe(false);
});

test("a narrow bar's hit area is at least 12px, centred on it; wider bars keep their own", () => {
  expect(hitArea(4)).toEqual({ offset: -4, width: 12 });
  expect(hitArea(8)).toEqual({ offset: -2, width: 12 });
  expect(hitArea(12)).toEqual({ offset: 0, width: 12 });
  expect(hitArea(40)).toEqual({ offset: 0, width: 40 });
});
