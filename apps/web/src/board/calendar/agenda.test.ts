import { expect, test } from "vitest";
import type { Column, Item } from "@/lib/types";
import { agendaDays, formatDayName } from "./agenda";
import { calendarEntries } from "./place";

const item = (id: string, values: Record<string, unknown> = {}): Item =>
  ({ id, name: id, groupId: "g1", parentId: null, position: 0, values }) as unknown as Item;
const column = (type: "date" | "timeline"): Column => ({ id: "c", type, scope: "item", settings: {} }) as unknown as Column;
const days = (list: ReturnType<typeof agendaDays>) => list.map((d) => [d.day, d.entries.map((e) => e.item.id)]);

test("only the shown month's days with items, in date order", () => {
  const items = [
    item("b", { c: { date: "2026-12-09" } }),
    item("a", { c: { date: "2026-12-02" } }),
    item("out", { c: { date: "2027-01-01" } }),
    item("before", { c: { date: "2026-11-30" } }),
    item("none"),
  ];
  const { entries } = calendarEntries(items, column("date"));
  expect(days(agendaDays("2026-12", entries, { today: "2026-11-28", byTime: true }))).toEqual([
    ["2026-12-02", ["a"]],
    ["2026-12-09", ["b"]],
  ]);
  expect(agendaDays("2026-10", entries, { today: "2026-11-28", byTime: true })).toEqual([]);
});

test("today leads when it is in the shown month and has items", () => {
  const items = [
    item("early", { c: { date: "2026-12-02" } }),
    item("now", { c: { date: "2026-12-10" } }),
    item("late", { c: { date: "2026-12-20" } }),
  ];
  const { entries } = calendarEntries(items, column("date"));
  expect(days(agendaDays("2026-12", entries, { today: "2026-12-10", byTime: true }))).toEqual([
    ["2026-12-10", ["now"]],
    ["2026-12-02", ["early"]],
    ["2026-12-20", ["late"]],
  ]);
  // Today without items: the days stay in date order.
  expect(days(agendaDays("2026-12", entries, { today: "2026-12-11", byTime: true })).map(([d]) => d)).toEqual(["2026-12-02", "2026-12-10", "2026-12-20"]);
});

test("a day's items: ranges first, then by time with byTime, else in the view's order", () => {
  const items = [
    item("late", { c: { date: "2026-12-08", time: "16:00" } }),
    item("early", { c: { date: "2026-12-08", time: "08:15" } }),
    item("allday", { c: { date: "2026-12-08" } }),
  ];
  const { entries } = calendarEntries(items, column("date"));
  expect(days(agendaDays("2026-12", entries, { today: "2026-11-28", byTime: true }))).toEqual([["2026-12-08", ["allday", "early", "late"]]]);
  expect(days(agendaDays("2026-12", entries, { today: "2026-11-28", byTime: false }))).toEqual([["2026-12-08", ["late", "early", "allday"]]]);
});

test("a range shows on each of its days inside the month", () => {
  const items = [item("trip", { c: { from: "2026-11-29", to: "2026-12-02" } }), item("one", { c: { from: "2026-12-02", to: "2026-12-02" } })];
  const { entries } = calendarEntries(items, column("timeline"));
  expect(days(agendaDays("2026-12", entries, { today: "2026-11-28", byTime: true }))).toEqual([
    ["2026-12-01", ["trip"]],
    ["2026-12-02", ["trip", "one"]],
  ]);
});

test("a day's name reads weekday, day and month", () => {
  expect(formatDayName("2026-11-28")).toBe("Saturday 28 November");
  expect(formatDayName("2027-01-04")).toBe("Monday 4 January");
});
