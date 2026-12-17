// packages/core/test/my-work-pure.test.ts
import { describe, expect, it, test } from "vitest";
import { assigneesOf, countedPeopleColumns, dateColumnOf, doneLabelIds, holdLabelIds, isDone, isOnHold, itemDate, myWorkDate, myWorkDateColumns, priorityColumnOf, priorityRank, statusColumnOf, type ColumnLike, type RollupDate } from "../src/my-work/assignment.ts";
import { focusTier } from "../src/my-work-merge.ts";
import { BUCKETS, bucketOf, upcomingDays } from "../src/my-work/buckets.ts";
import { addDays, localDay, localHour, safeTimeZone, shortDay, weekday, zonedTime } from "../src/my-work/days.ts";
import { pickFocus, scoreItem, type FocusCandidate, type Signals } from "../src/my-work/score.ts";
import { snoozeUntil } from "../src/my-work/snooze.ts";
import { standupWindow } from "../src/my-work/standup.ts";

const col = (id: string, type: string, settings: Record<string, unknown> = {}, position = 0): ColumnLike =>
  ({ id, type, scope: "item", position, settings });
const status = col("st", "status", { labels: [{ id: "w", name: "Working on it", color: "orange" }, { id: "d", name: "Done", color: "green" }] }, 1);
const prio = col("pr", "priority", { labels: [{ id: "c", name: "Critical", color: "red" }, { id: "h", name: "High", color: "orange" }, { id: "l", name: "Low", color: "gray" }] }, 2);
const owner = col("ow", "people", {}, 0);
const reviewer = col("rv", "people", { countsForMyWork: false }, 3);
const due = col("du", "date", {}, 4);
const span = col("tl", "timeline", {}, 5);
const cols = [owner, status, prio, reviewer, due, span];

test("days: local day and hour follow the time zone", () => {
  const now = new Date("2026-11-14T23:30:00Z");
  expect(localDay(now, "UTC")).toBe("2026-11-14");
  expect(localDay(now, "Asia/Jerusalem")).toBe("2026-11-15");
  expect(localHour(now, "America/New_York")).toBe(18);
  expect(addDays("2026-03-28", 2)).toBe("2026-03-30"); // across a DST change
  expect(weekday("2026-11-16")).toBe(0); // Monday
  expect(zonedTime("2026-11-15", 9, "Asia/Jerusalem").toISOString()).toBe("2026-11-15T07:00:00.000Z");
  expect(safeTimeZone("Not/AZone")).toBe("UTC");
  expect(safeTimeZone(null)).toBe("UTC");
});

test("assignment: only counted people columns make an item mine", () => {
  expect(countedPeopleColumns(cols).map((c) => c.id)).toEqual(["ow"]);
  expect([...assigneesOf({ ow: ["u1"], rv: ["u2"] }, cols)]).toEqual(["u1"]);
});

test("assignment: done, date and priority", () => {
  expect(isDone({ st: "d" }, cols)).toBe(true);
  expect(isDone({ st: "w" }, cols)).toBe(false);
  expect(isDone({ st: "x" }, [col("st", "status", { labels: [{ id: "x", name: "Shipped", color: "green" }] })])).toBe(true); // green fallback
  expect(itemDate({ du: { date: "2026-11-20" } }, cols)).toBe("2026-11-20");
  expect(itemDate({ tl: { from: "2026-11-01", to: "2026-11-09" } }, [span])).toBe("2026-11-09");
  expect(itemDate({}, cols)).toBeNull();
  // A board with both: the Date wins, and an empty Date falls back to the Timeline's end.
  expect(itemDate({ du: { date: "2026-11-20" }, tl: { from: "2026-11-01", to: "2026-11-09" } }, cols)).toBe("2026-11-20");
  expect(itemDate({ tl: { from: "2026-11-01", to: "2026-11-09" } }, cols)).toBe("2026-11-09");
  expect(priorityRank({ pr: "h" }, cols)).toBe(2);
  expect(priorityRank({}, cols)).toBeNull();
});

test("assignment: the date column a row shows is the one its date came from", () => {
  expect(dateColumnOf({ du: { date: "2026-11-20" } }, cols)?.id).toBe("du");
  expect(dateColumnOf({ tl: { from: "2026-11-01", to: "2026-11-09" } }, cols)?.id).toBe("tl");
  expect(dateColumnOf({}, cols)?.id).toBe("du"); // no date: the Date column, to set one
  expect(dateColumnOf({}, [span])?.id).toBe("tl");
  expect(dateColumnOf({}, [status])).toBeUndefined();
});

test("done: the doneLabelIds list in label order, the older doneLabelId, an empty list, else the default", () => {
  const labels = [
    { id: "w", name: "Working on it", color: "orange" }, { id: "d", name: "Done", color: "green" },
    { id: "s", name: "Shipped", color: "green" }, { id: "x", name: "Cancelled", color: "gray" },
  ];
  const st = (settings: Record<string, unknown>) => col("st", "status", { labels, ...settings }, 1);
  expect([...doneLabelIds(st({ doneLabelIds: ["x", "s"] }))]).toEqual(["s", "x"]);
  expect(isDone({ st: "x" }, [st({ doneLabelIds: ["s", "x"] })])).toBe(true);
  expect(isDone({ st: "d" }, [st({ doneLabelIds: ["s", "x"] })])).toBe(false);
  // The older single id still counts, and the list wins over it.
  expect([...doneLabelIds(st({ doneLabelId: "s" }))]).toEqual(["s"]);
  expect([...doneLabelIds(st({ doneLabelId: "s", doneLabelIds: ["x"] }))]).toEqual(["x"]);
  // [] means no label counts as done.
  expect([...doneLabelIds(st({ doneLabelIds: [] }))]).toEqual([]);
  expect(isDone({ st: "d" }, [st({ doneLabelIds: [] })])).toBe(false);
  expect([...doneLabelIds(st({}))]).toEqual(["d"]);
  expect([...doneLabelIds(st({ doneLabelId: "gone" }))]).toEqual(["d"]);
});

test("on hold: chosen ids, an empty list means none, default names, and Done wins", () => {
  const labels = [
    { id: "w", name: "Working on it", color: "orange" }, { id: "d", name: "Done", color: "green" },
    { id: "h", name: " On Hold ", color: "gray" }, { id: "p", name: "Paused", color: "gray" },
    { id: "b", name: "blocked", color: "red" }, { id: "wt", name: "WAITING", color: "blue" }, { id: "s", name: "Stuck", color: "red" },
  ];
  const st = (settings: Record<string, unknown>) => col("st", "status", { labels, ...settings }, 1);
  // Stuck is one of the default names.
  expect([...holdLabelIds(st({}))].sort()).toEqual(["b", "h", "p", "s", "wt"]);
  expect([...holdLabelIds(st({ holdLabelIds: ["s"] }))]).toEqual(["s"]);
  expect([...holdLabelIds(st({ holdLabelIds: [] }))]).toEqual([]);
  // A label can't be both: the Done rule wins.
  expect([...holdLabelIds(st({ holdLabelIds: ["s", "d"] }))]).toEqual(["s"]);
  expect([...holdLabelIds(st({ doneLabelId: "b" }))].sort()).toEqual(["h", "p", "s", "wt"]);
  expect(isOnHold({ st: "h" }, [st({})])).toBe(true);
  expect(isOnHold({ st: "s" }, [st({})])).toBe(true);
  expect(isOnHold({ st: "s" }, [st({ holdLabelIds: ["h"] })])).toBe(false);
  expect(isOnHold({ st: "s" }, [st({ holdLabelIds: ["s"] })])).toBe(true);
  expect(isOnHold({ st: "h" }, [st({ holdLabelIds: [] })])).toBe(false);
  expect(isOnHold({ st: "b" }, [st({ doneLabelId: "b" })])).toBe(false);
  expect([...holdLabelIds(st({ doneLabelIds: ["d", "p"], holdLabelIds: ["p", "s"] }))]).toEqual(["s"]);
  expect(isOnHold({ st: "p" }, [st({ doneLabelIds: ["d", "p"] })])).toBe(false);
  expect(isOnHold({}, [st({})])).toBe(false);
  expect(isOnHold({ st: "h" }, [])).toBe(false);
});

const base: Signals ={ date: null, start: null, priorityRank: null, priorityName: null, assignedAt: null, unreadMention: false, snoozeEndedToday: false };
const now = new Date("2026-11-14T10:00:00Z");

test("score: overdue, due soon, priority and reasons", () => {
  expect(scoreItem({ ...base, date: "2026-11-11" }, "2026-11-14", now)).toEqual({ score: 55, reasons: ["3 days overdue"] });
  expect(scoreItem({ ...base, date: "2026-11-14", priorityRank: 2, priorityName: "High" }, "2026-11-14", now))
    .toEqual({ score: 50, reasons: ["Due today", "High priority"] });
  expect(scoreItem({ ...base, date: "2026-11-15" }, "2026-11-14", now).score).toBe(20);
  expect(scoreItem({ ...base, date: "2025-01-01" }, "2026-11-14", now).score).toBe(150); // capped
  expect(scoreItem({ ...base, assignedAt: "2026-11-14T01:00:00Z" }, "2026-11-14", now).reasons).toEqual(["Newly assigned"]);
  expect(scoreItem(base, "2026-11-14", now)).toEqual({ score: 0, reasons: [] });
});

test("score: a range running today is in progress; one ending today is due today", () => {
  expect(scoreItem({ ...base, start: "2026-11-13", date: "2026-11-17" }, "2026-11-14", now))
    .toEqual({ score: 30, reasons: ["In progress, ends Nov 17"] });
  expect(scoreItem({ ...base, start: "2026-11-14", date: "2026-11-15" }, "2026-11-14", now).reasons).toEqual(["In progress, ends Nov 15"]);
  expect(scoreItem({ ...base, start: "2026-11-10", date: "2026-11-14" }, "2026-11-14", now)).toEqual({ score: 35, reasons: ["Due today"] });
  // Not started yet: scored as due soon (or not at all), like a plain date.
  expect(scoreItem({ ...base, start: "2026-11-15", date: "2026-11-15" }, "2026-11-14", now).reasons).toEqual(["Due tomorrow"]);
  expect(shortDay("2026-12-04")).toBe("Dec 4");
});

test("focusTier: due today, running today; everything else is not Focus", () => {
  const t = "2026-11-14";
  expect(focusTier({ date: t, dateStart: "2026-11-01" }, t)).toBe(0);
  expect(focusTier({ date: t }, t)).toBe(0);
  expect(focusTier({ date: "2026-11-17", dateStart: t }, t)).toBe(1);
  expect(focusTier({ date: "2026-11-17", dateStart: "2026-11-15" }, t)).toBe(2);
  expect(focusTier({ date: "2026-11-15" }, t)).toBe(2);
  expect(focusTier({ date: null }, t)).toBe(2);
  expect(focusTier({ date: "2026-11-10" }, t)).toBe(2);
});

const cand = (id: string, over: Partial<FocusCandidate> = {}): FocusCandidate =>
  ({ id, score: 0, date: null, dateStart: null, parentId: null, ...over });

test("focus: only due today and running today, by tier then score, at most 7, no fill", () => {
  const t = "2026-11-14";
  const all = [
    cand("undated", { score: 99 }),
    cand("tomorrow", { score: 60, date: "2026-11-15" }),
    cand("late", { score: 150, date: "2026-11-10" }),
    cand("running", { score: 55, date: "2026-11-17", dateStart: "2026-11-13" }),
    cand("today-low", { score: 35, date: t }),
    cand("today-high", { score: 60, date: t }),
  ];
  expect(pickFocus(all, t)).toEqual(["today-high", "today-low", "running"]);
  expect(pickFocus([cand("a", { date: "2026-11-15" })], t)).toEqual([]);
  const many = Array.from({ length: 9 }, (_, i) => cand(`i${i}`, { score: 50 - i, date: t }));
  expect(pickFocus(many, t)).toEqual(["i0", "i1", "i2", "i3", "i4", "i5", "i6"]);
});

test("focus: a parent gives way to its qualifying subitem, even past the cap", () => {
  const t = "2026-11-14";
  const running = { date: "2026-11-17", dateStart: "2026-11-13" };
  const fillers = Array.from({ length: 6 }, (_, i) => cand(`f${i}`, { score: 40 - i, date: t }));
  const parent = cand("parent", { score: 30, ...running });
  const sub = cand("sub", { score: 0, parentId: "parent", ...running });
  const extra = cand("extra", { score: 0, ...running });
  expect(pickFocus([...fillers, parent, sub, extra], t)).toEqual(["f0", "f1", "f2", "f3", "f4", "f5", "sub"]);
  expect(pickFocus([parent, sub, extra], t)).toEqual(["sub", "extra"]);
});

test("buckets and upcoming", () => {
  const today = "2026-11-11"; // Wednesday
  expect(bucketOf("2026-11-10", today)).toBe("overdue");
  expect(bucketOf("2026-11-11", today)).toBe("today");
  expect(bucketOf("2026-11-15", today)).toBe("this_week");
  expect(bucketOf("2026-11-16", today)).toBe("next_week");
  expect(bucketOf("2026-11-23", today)).toBe("later");
  expect(bucketOf(null, today)).toBe("no_date");
  const days = upcomingDays(today);
  expect(days).toHaveLength(14);
  expect(days[0]).toBe("2026-11-11");
  expect(days[13]).toBe("2026-11-24");
});

test("bucket labels: Overdue, then monday's names; the keys stay", () => {
  expect(BUCKETS.map((b) => [b.key, b.label])).toEqual([
    ["overdue", "Overdue"], ["today", "Today"], ["this_week", "This week"],
    ["next_week", "Next week"], ["later", "Later"], ["no_date", "Without a date"],
  ]);
});

test("snooze presets in the user's time zone", () => {
  const at = new Date("2026-11-14T10:00:00Z"); // Saturday, 12:00 in Jerusalem
  expect(snoozeUntil("later_today", at, "Asia/Jerusalem").toISOString()).toBe("2026-11-14T13:00:00.000Z");
  expect(snoozeUntil("tomorrow", at, "Asia/Jerusalem").toISOString()).toBe("2026-11-15T07:00:00.000Z");
  expect(snoozeUntil("next_week", at, "Asia/Jerusalem").toISOString()).toBe("2026-11-16T07:00:00.000Z");
});

test("myWorkDateColumns: ranked Date and Timeline columns by rank, else the first Date then the first Timeline", () => {
  const start = col("sd", "date", {}, 1);
  const end = col("ed", "date", { myWorkDateRank: 1 }, 2);
  const tl = col("t2", "timeline", { myWorkDateRank: 2 }, 0);
  const stray = col("x", "text", { myWorkDateRank: 1 }, 3);
  expect(myWorkDateColumns([start, end, tl, stray]).map((c) => c.id)).toEqual(["ed", "t2"]);
  expect(myWorkDateColumns(cols).map((c) => c.id)).toEqual(["du", "tl"]);
  expect(myWorkDateColumns([span]).map((c) => c.id)).toEqual(["tl"]);
  // Equal ranks fall back to position.
  const a = col("a", "date", { myWorkDateRank: 1 }, 9);
  const b = col("b", "date", { myWorkDateRank: 1 }, 2);
  expect(myWorkDateColumns([a, b]).map((c) => c.id)).toEqual(["b", "a"]);
});

test("itemDate reads the ranked columns in order and skips empty ones; a Timeline gives its end", () => {
  const start = col("sd", "date", {}, 1);
  const end = col("ed", "date", { myWorkDateRank: 1 }, 2);
  const tl = col("t2", "timeline", { myWorkDateRank: 2 }, 3);
  const board = [start, end, tl];
  expect(itemDate({ sd: { date: "2026-12-01" }, ed: { date: "2026-12-09" } }, board)).toBe("2026-12-09");
  expect(itemDate({ sd: { date: "2026-12-01" }, t2: { from: "2026-12-02", to: "2026-12-04" } }, board)).toBe("2026-12-04");
  expect(itemDate({ sd: { date: "2026-12-01" } }, board)).toBeNull();
  expect(dateColumnOf({ sd: { date: "2026-12-01" } }, board)!.id).toBe("ed");
  expect(dateColumnOf({ t2: { from: "2026-12-02", to: "2026-12-04" } }, board)!.id).toBe("t2");
});

test("myWorkDate: a Timeline gives its start; with no Date or Timeline value, a span, earliest or latest rollup", () => {
  const board = [due, span, col("ru", "rollup", { function: "span" }, 6), col("rl", "rollup", { function: "latest" }, 7)];
  const none = () => null;
  expect(myWorkDate({ du: { date: "2026-12-01" } }, board, none)).toMatchObject({ date: "2026-12-01", start: null, column: { id: "du" } });
  expect(myWorkDate({ tl: { from: "2026-11-30", to: "2026-12-04" } }, board, none)).toMatchObject({ date: "2026-12-04", start: "2026-11-30", column: { id: "tl" } });
  const reads: string[] = [];
  const read = (c: ColumnLike): RollupDate | null => {
    reads.push(c.id);
    return c.id === "ru" ? { kind: "range", from: "2026-12-01", to: "2026-12-04" } : { kind: "date", value: "2026-12-09" };
  };
  expect(myWorkDate({}, board, read)).toMatchObject({ date: "2026-12-04", start: "2026-12-01", column: { id: "ru" } });
  expect(myWorkDate({}, [board[3]!], read)).toMatchObject({ date: "2026-12-09", start: null, column: { id: "rl" } });
  // days and count rollups give numbers: never read.
  reads.length = 0;
  expect(myWorkDate({}, [col("rd", "rollup", { function: "days" }), col("rc", "rollup", { function: "count" })], read)).toBeNull();
  expect(reads).toEqual([]);
  // Without a reader, rollups are skipped.
  expect(myWorkDate({}, board)).toBeNull();
});

test("standupWindow: the previous and next standup days around a day", () => {
  // 2026-11-30 is a Monday. Days: Monday (1) and Wednesday (3).
  expect(standupWindow([1, 3], "2026-12-02")).toEqual({ from: "2026-11-30", next: "2026-12-07" }); // on Wednesday
  expect(standupWindow([1, 3], "2026-11-30")).toEqual({ from: "2026-11-25", next: "2026-12-02" }); // on Monday
  expect(standupWindow([1, 3], "2026-12-01")).toEqual({ from: "2026-11-30", next: "2026-12-02" }); // on Tuesday
  expect(standupWindow([1], "2026-11-30")).toEqual({ from: "2026-11-23", next: "2026-12-07" }); // one day: a week
  expect(standupWindow([7], "2026-12-06")).toEqual({ from: "2026-11-29", next: "2026-12-13" }); // Sunday
  expect(standupWindow([], "2026-12-02")).toEqual({ from: "2026-11-25", next: "2026-12-09" }); // none: 7 days
});

describe("a Status column titled Priority", () => {
  const status = { id: "s", type: "status", title: "Status", scope: "item" as const, position: 2,
    settings: { labels: [{ id: "todo", name: "To Do", color: "teal" }, { id: "done", name: "Done", color: "green" }] } };
  const prioStatus = { id: "p", type: "status", title: " priority ", scope: "item" as const, position: 1,
    settings: { labels: [{ id: "crit", name: "Critical", color: "green" }, { id: "high", name: "High", color: "indigo" }] } };
  const prio = { id: "q", type: "priority", title: "Urgency", scope: "item" as const, position: 5, settings: { labels: [{ id: "x", name: "P1", color: "red" }] } };

  it("is the priority column when there is no priority-type column", () => {
    expect(priorityColumnOf([status, prioStatus])?.id).toBe("p");
    expect(priorityRank({ p: "high" }, [status, prioStatus])).toBe(2);
  });
  it("a priority-type column wins over it", () => {
    expect(priorityColumnOf([status, prioStatus, prio])?.id).toBe("q");
  });
  it("is never the status column, even when it comes first", () => {
    expect(statusColumnOf([status, prioStatus])?.id).toBe("s");
    // "Critical" is green, but it's a priority, so the item isn't done.
    expect(isDone({ p: "crit" }, [status, prioStatus])).toBe(false);
    expect(isDone({ s: "done" }, [status, prioStatus])).toBe(true);
  });
  it("leaves boards without one alone", () => {
    expect(priorityColumnOf([status])).toBeUndefined();
    expect(statusColumnOf([prioStatus])).toBeUndefined();
  });
});
