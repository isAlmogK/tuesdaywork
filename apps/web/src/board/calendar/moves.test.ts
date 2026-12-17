import { expect, test } from "vitest";
import { dropValue, moveDate, resizeRange, shiftRange, valueOnDay } from "./moves";

test("moving a Date keeps its time", () => {
  expect(moveDate({ date: "2026-12-03", time: "09:30" }, 2)).toEqual({ date: "2026-12-05", time: "09:30" });
  expect(moveDate({ date: "2026-12-31" }, 1)).toEqual({ date: "2027-01-01" });
  expect(moveDate({ date: "2026-03-01" }, -1)).toEqual({ date: "2026-02-28" });
});

test("shifting a Timeline keeps its length", () => {
  expect(shiftRange({ from: "2026-12-28", to: "2027-01-02" }, 7)).toEqual({ from: "2027-01-04", to: "2027-01-09" });
  expect(shiftRange({ from: "2026-12-03", to: "2026-12-03" }, -3)).toEqual({ from: "2026-11-30", to: "2026-11-30" });
});

test("resizing moves one end and never lets the ends cross", () => {
  const range = { from: "2026-12-07", to: "2026-12-10" };
  expect(resizeRange(range, "to", "2026-12-14")).toEqual({ from: "2026-12-07", to: "2026-12-14" });
  expect(resizeRange(range, "from", "2026-12-01")).toEqual({ from: "2026-12-01", to: "2026-12-10" });
  // Past the other end: the range shrinks to that one day.
  expect(resizeRange(range, "to", "2026-12-02")).toEqual({ from: "2026-12-07", to: "2026-12-07" });
  expect(resizeRange(range, "from", "2026-12-20")).toEqual({ from: "2026-12-10", to: "2026-12-10" });
});

test("a drop turns into the column's next value, or null when nothing changes", () => {
  const date = { date: "2026-12-03", time: "14:00" };
  expect(dropValue({ mode: "move", value: date, grabbed: "2026-12-03" }, "2026-12-09")).toEqual({ date: "2026-12-09", time: "14:00" });
  expect(dropValue({ mode: "move", value: date, grabbed: "2026-12-03" }, "2026-12-03")).toBeNull();

  const range = { from: "2026-12-07", to: "2026-12-10" };
  // Picked up on its third day and dropped on the 15th: the whole range moves 6 days.
  expect(dropValue({ mode: "move", value: range, grabbed: "2026-12-09" }, "2026-12-15")).toEqual({ from: "2026-12-13", to: "2026-12-16" });
  expect(dropValue({ mode: "to", value: range, grabbed: "2026-12-10" }, "2026-12-12")).toEqual({ from: "2026-12-07", to: "2026-12-12" });
  expect(dropValue({ mode: "from", value: range, grabbed: "2026-12-07" }, "2026-12-07")).toBeNull();
  // A resize handle only applies to a Timeline value.
  expect(dropValue({ mode: "to", value: date, grabbed: "2026-12-03" }, "2026-12-05")).toBeNull();
});

test("a value on one day: a Date's day, or a one-day Timeline", () => {
  expect(valueOnDay("date", "2026-12-09")).toEqual({ date: "2026-12-09" });
  expect(valueOnDay("timeline", "2026-12-09")).toEqual({ from: "2026-12-09", to: "2026-12-09" });
});
