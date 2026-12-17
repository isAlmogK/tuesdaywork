import { expect, test } from "vitest";
import { eventsBySection, eventWhen, interleave, loadShowEvents, meetingLine, reconnectHref, saveShowEvents, withoutDone } from "./calendar-events";

const e = (id: string, bucket: "today" | "this_week" | "next_week", day: string, allDay = false) =>
  ({ id, calendarName: "Work", title: id, link: "https://g", allDay, day, bucket, time: allDay ? null : "09:00–10:00", startsAt: `${day}T09:00:00Z`, endsAt: `${day}T10:00:00Z` });

test("events group by section, keeping core's order", () => {
  const s = eventsBySection([e("a", "today", "2026-12-01"), e("b", "this_week", "2026-12-03"), e("c", "today", "2026-12-01", true)]);
  expect(s.today!.map((x) => x.id)).toEqual(["a", "c"]);
  expect(s.this_week!.map((x) => x.id)).toEqual(["b"]);
  expect(s.next_week).toBeUndefined();
});

test("within a section, a day's events come before that day's items; items without a date stay last", () => {
  const rows = interleave([e("ev1", "this_week", "2026-12-03")], [{ id: "i1", date: "2026-12-02" }, { id: "i2", date: "2026-12-03" }, { id: "i3", date: null }]);
  expect(rows.map((r) => r.kind === "event" ? r.event.id : r.itemId)).toEqual(["i1", "ev1", "i2", "i3"]);
});

test("events after every dated item go last, before the dateless ones; no events leaves the items as they are", () => {
  const evs = [e("ev1", "this_week", "2026-12-02"), e("ev2", "this_week", "2026-12-05")];
  const rows = interleave(evs, [{ id: "i1", date: "2026-12-03" }, { id: "i2", date: null }]);
  expect(rows.map((r) => r.kind === "event" ? r.event.id : r.itemId)).toEqual(["ev1", "i1", "ev2", "i2"]);
  expect(interleave(evs, []).map((r) => r.kind === "event" ? r.event.id : r.itemId)).toEqual(["ev1", "ev2"]);
  expect(interleave(undefined, [{ id: "i1", date: null }])).toEqual([{ kind: "item", itemId: "i1" }]);
});

test("the Show calendar events switch is remembered per user, on by default", () => {
  const mem = new Map<string, string>();
  const store = { getItem: (k: string) => mem.get(k) ?? null, setItem: (k: string, v: string) => void mem.set(k, v) };
  expect(loadShowEvents(store, "u1")).toBe(true);
  saveShowEvents(store, "u1", false);
  expect(loadShowEvents(store, "u1")).toBe(false);
  expect(mem.get("tuesday:my-work:calendar:u1")).toBe("0");
  expect(loadShowEvents(store, "u2")).toBe(true);
  saveShowEvents(store, "u1", true);
  expect(loadShowEvents(store, "u1")).toBe(true);
  // No storage, or storage that throws: on.
  expect(loadShowEvents(null, "u1")).toBe(true);
  expect(loadShowEvents({ getItem: () => { throw new Error("blocked"); } }, "u1")).toBe(true);
});

test("the Plan my day meetings line drops the zero part", () => {
  expect(meetingLine(0)).toBeNull();
  expect(meetingLine(150)).toBe("You have 2h 30m of meetings today");
  expect(meetingLine(120)).toBe("You have 2h of meetings today");
  expect(meetingLine(45)).toBe("You have 45m of meetings today");
});

test("reconnecting from My Work asks for write access again when the person had it", () => {
  expect(reconnectHref(true)).toBe("/api/calendar/connect?write=1&return=/my-work");
  expect(reconnectHref(false)).toBe("/api/calendar/connect?return=/my-work");
});

test("an event's Date cell: the start time today; later sections add the weekday, so This week says which day", () => {
  expect(eventWhen(e("a", "today", "2026-12-01"))).toBe("09:00");
  expect(eventWhen(e("b", "today", "2026-12-01", true))).toBe("All day");
  expect(eventWhen(e("c", "this_week", "2026-12-03"))).toBe("Thu 09:00");
  expect(eventWhen(e("d", "next_week", "2026-12-07", true))).toBe("Mon · All day");
});

test("events marked done leave the list at once; the rest keep their order", () => {
  const evs = [e("a", "today", "2026-12-01"), e("b", "today", "2026-12-01"), e("c", "this_week", "2026-12-03")];
  expect(withoutDone(evs, new Set(["b"])).map((x) => x.id)).toEqual(["a", "c"]);
  expect(withoutDone(evs, new Set())).toBe(evs);
});
