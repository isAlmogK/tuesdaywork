import { expect, test } from "vitest";
import type { Column, Item } from "@/lib/types";
import { calendarEntries, chipLabel, layoutWeek, splitDay, type CalendarEntry } from "./place";

const item = (id: string, values: Record<string, unknown> = {}): Item =>
  ({ id, name: id, groupId: "g1", parentId: null, position: 0, values }) as unknown as Item;
const column = (type: "date" | "timeline"): Column => ({ id: "c", type, scope: "item", settings: {} }) as unknown as Column;

const WEEK = ["2026-12-07", "2026-12-08", "2026-12-09", "2026-12-10", "2026-12-11", "2026-12-12", "2026-12-13"];
const ids = (list: CalendarEntry[]) => list.map((e) => e.item.id);

test("Date values become day entries; items without one are undated", () => {
  const items = [item("a", { c: { date: "2026-12-07", time: "09:30" } }), item("b"), item("c", { c: { date: "soon" } }), item("d", { c: null })];
  const { entries, undated } = calendarEntries(items, column("date"));
  expect(entries).toEqual([{ kind: "day", item: items[0], value: { date: "2026-12-07", time: "09:30" } }]);
  expect(undated.map((i) => i.id)).toEqual(["b", "c", "d"]);
});

test("Timeline values become ranges; a reversed range is put the right way round", () => {
  const items = [item("a", { c: { from: "2026-12-07", to: "2026-12-09" } }), item("b", { c: { from: "2026-12-09", to: "2026-12-08" } }), item("c", { c: { from: "2026-12-09" } })];
  const { entries, undated } = calendarEntries(items, column("timeline"));
  expect(entries.map((e) => e.value)).toEqual([{ from: "2026-12-07", to: "2026-12-09" }, { from: "2026-12-08", to: "2026-12-09" }]);
  expect(undated.map((i) => i.id)).toEqual(["c"]);
});

test("chips land on their day; with byTime, untimed first and then by time, else in the view's order", () => {
  const items = [
    item("late", { c: { date: "2026-12-08", time: "16:00" } }),
    item("early", { c: { date: "2026-12-08", time: "08:15" } }),
    item("allday", { c: { date: "2026-12-08" } }),
    item("other", { c: { date: "2026-12-20" } }),
  ];
  const { entries } = calendarEntries(items, column("date"));
  const timed = layoutWeek(WEEK, entries, { byTime: true });
  expect(ids(timed.days.get("2026-12-08")!.chips)).toEqual(["allday", "early", "late"]);
  expect(timed.days.get("2026-12-07")!.chips).toEqual([]);
  expect([...timed.days.keys()]).toEqual(WEEK);
  const sorted = layoutWeek(WEEK, entries, { byTime: false });
  expect(ids(sorted.days.get("2026-12-08")!.chips)).toEqual(["late", "early", "allday"]);
});

test("bars are cut at the week's ends and stacked in lanes", () => {
  const items = [
    item("long", { c: { from: "2026-12-01", to: "2026-12-09" } }), // starts last week, ends Wednesday
    item("mid", { c: { from: "2026-12-09", to: "2026-12-12" } }), // overlaps long on Wednesday
    item("after", { c: { from: "2026-12-10", to: "2026-12-20" } }), // free of long, overlaps mid, runs into next week
    item("away", { c: { from: "2026-12-21", to: "2026-12-22" } }),
  ];
  const { entries } = calendarEntries(items, column("timeline"));
  const week = layoutWeek(WEEK, entries, { byTime: true });
  const bars = week.bars.map((b) => ({ id: b.entry.item.id, col: b.col, span: b.span, lane: b.lane, starts: b.startsHere, ends: b.endsHere }));
  expect(bars).toEqual([
    { id: "long", col: 0, span: 3, lane: 0, starts: false, ends: true },
    { id: "mid", col: 2, span: 4, lane: 1, starts: true, ends: true },
    { id: "after", col: 3, span: 4, lane: 0, starts: true, ends: false },
  ]);
  expect(week.lanes).toBe(2);
  expect(week.bars[0]!.start).toBe("2026-12-07");
  expect(week.bars[0]!.end).toBe("2026-12-09");
});

test("longer bars take the upper lane when they start on the same day", () => {
  const items = [item("short", { c: { from: "2026-12-08", to: "2026-12-08" } }), item("long", { c: { from: "2026-12-08", to: "2026-12-11" } })];
  const week = layoutWeek(WEEK, calendarEntries(items, column("timeline")).entries, { byTime: true });
  expect(week.bars.map((b) => [b.entry.item.id, b.lane])).toEqual([["long", 0], ["short", 1]]);
});

test("a day keeps 3 lanes and 3 chips; the rest count towards +N more, and the full list keeps them all", () => {
  const ranges = ["r1", "r2", "r3", "r4"].map((id) => item(id, { c: { from: "2026-12-08", to: "2026-12-09" } }));
  const week = layoutWeek(WEEK, calendarEntries(ranges, column("timeline")).entries, { byTime: true });
  expect(week.lanes).toBe(4);
  expect(week.days.get("2026-12-08")!.more).toBe(1); // r4 sits in a fourth lane
  expect(ids(week.days.get("2026-12-08")!.all)).toEqual(["r1", "r2", "r3", "r4"]);
  expect(week.days.get("2026-12-10")!.more).toBe(0);

  const dates = ["a", "b", "c", "d", "e"].map((id) => item(id, { c: { date: "2026-12-11" } }));
  const day = layoutWeek(WEEK, calendarEntries(dates, column("date")).entries, { byTime: true }).days.get("2026-12-11")!;
  expect(ids(day.chips)).toEqual(["a", "b", "c"]);
  expect(day.more).toBe(2);
  expect(ids(day.all)).toEqual(["a", "b", "c", "d", "e"]);
});

test("splitDay shows up to the limit and counts the rest", () => {
  expect(splitDay([1, 2, 3], 3)).toEqual({ shown: [1, 2, 3], more: 0 });
  expect(splitDay([1, 2, 3, 4, 5, 6, 7], 3)).toEqual({ shown: [1, 2, 3], more: 4 });
  expect(splitDay([], 3)).toEqual({ shown: [], more: 0 });
});

// One string, so screen readers (and Chromium's name) hear "Name, day" with no stray space before the comma.
test("chipLabel is the name, then the day or range, with Overdue and the time first when they apply", () => {
  const day = (iso: string) => `day ${iso}`;
  const one: CalendarEntry = { kind: "day", item: item("Write post"), value: { date: "2026-11-27" } };
  const timed: CalendarEntry = { kind: "day", item: item("Standup"), value: { date: "2026-11-27", time: "09:30" } };
  const range: CalendarEntry = { kind: "range", item: item("Launch"), value: { from: "2026-11-27", to: "2026-11-30" } };
  const single: CalendarEntry = { kind: "range", item: item("Demo"), value: { from: "2026-11-27", to: "2026-11-27" } };
  expect(chipLabel(one, day)).toBe("Write post, day 2026-11-27");
  expect(chipLabel(timed, day, { time: "09:30", overdue: true })).toBe("Overdue: 09:30 Standup, day 2026-11-27");
  expect(chipLabel(range, day)).toBe("Launch, day 2026-11-27 to day 2026-11-30");
  expect(chipLabel(single, day)).toBe("Demo, day 2026-11-27");
});
