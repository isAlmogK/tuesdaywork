import { expect, test } from "vitest";
import { eventBody, eventIdFor, meetingMinutes, placeEvents } from "../src/calendar/map.ts";
import type { GoogleEvent } from "../src/calendar/types.ts";

const base = { syncId: "s1", itemId: "i1", itemName: "Launch", boardName: "Roadmap", groupName: "Q1", itemUrl: "https://t/x", timeZone: "Europe/Tallinn" };

test("event ids are stable, 65 characters, in Google's alphabet", () => {
  const id = eventIdFor("s1", "i1");
  expect(id).toBe(eventIdFor("s1", "i1"));
  expect(id).toMatch(/^t[0-9a-f]{64}$/);
  expect(id).not.toBe(eventIdFor("s1", "i2"));
});

test("a date is all day, a date with a time is one hour, a timeline ends the day after its last day", () => {
  expect(eventBody({ ...base, column: "date", value: { date: "2026-12-07" } })!.start).toEqual({ date: "2026-12-07" });
  expect(eventBody({ ...base, column: "date", value: { date: "2026-12-07" } })!.end).toEqual({ date: "2026-12-08" });
  const timed = eventBody({ ...base, column: "date", value: { date: "2026-12-31", time: "23:30" } })!;
  expect(timed.start).toEqual({ dateTime: "2026-12-31T23:30:00", timeZone: "Europe/Tallinn" });
  expect(timed.end).toEqual({ dateTime: "2027-01-01T00:30:00", timeZone: "Europe/Tallinn" });
  const span = eventBody({ ...base, column: "timeline", value: { from: "2026-12-01", to: "2026-12-03" } })!;
  expect([span.start, span.end]).toEqual([{ date: "2026-12-01" }, { date: "2026-12-04" }]);
});

test("the body names the item, links back, and is tagged; an empty value has no event", () => {
  const b = eventBody({ ...base, column: "date", value: { date: "2026-12-07" } })!;
  expect(b.summary).toBe("Launch");
  expect(b.description).toBe("Roadmap · Q1\nOpen in Tuesday: https://t/x");
  expect(b.extendedProperties.private).toEqual({ tuesdayItemId: "i1", tuesdaySyncId: "s1" });
  expect(eventBody({ ...base, column: "date", value: null })).toBeNull();
});

const ev = (p: Partial<GoogleEvent>): GoogleEvent => ({ id: "e", cancelled: false, declined: false, fromTuesday: false, title: "Demo", link: "https://g", allDay: false, start: "", end: "", ...p });

test("events land in Today, This week and Next week by their day in the zone; ended, declined and cancelled drop", () => {
  const now = new Date("2026-12-01T10:00:00Z"); // Tuesday, 12:00 in Tallinn
  const out = placeEvents([
    { calendarName: "Work", events: [
      ev({ id: "a", start: "2026-12-01T12:00:00Z", end: "2026-12-01T12:30:00Z" }),       // today 14:00–14:30
      ev({ id: "b", start: "2026-12-01T07:00:00Z", end: "2026-12-01T08:00:00Z" }),       // ended
      ev({ id: "c", allDay: true, start: "2026-12-03", end: "2026-12-04" }),             // this week
      ev({ id: "d", start: "2026-12-09T09:00:00Z", end: "2026-12-09T10:00:00Z" }),       // next week
      ev({ id: "e", declined: true, start: "2026-12-01T13:00:00Z", end: "2026-12-01T14:00:00Z" }),
      ev({ id: "f", cancelled: true, start: "2026-12-01T13:00:00Z", end: "2026-12-01T14:00:00Z" }),
    ] },
  ], { now, today: "2026-12-01", timeZone: "Europe/Tallinn" });
  expect(out.map((e) => [e.id, e.bucket, e.day, e.time])).toEqual([
    ["a", "today", "2026-12-01", "14:00–14:30"],
    ["c", "this_week", "2026-12-03", null],
    ["d", "next_week", "2026-12-09", "11:00–12:00"],
  ]);
  expect(meetingMinutes(out, "2026-12-01", now)).toBe(30);
});

test("events Tuesday wrote are neither rows nor meeting minutes", () => {
  const now = new Date("2026-12-01T10:00:00Z");
  const out = placeEvents([
    { calendarName: "Work", events: [
      ev({ id: "mine", start: "2026-12-01T12:00:00Z", end: "2026-12-01T13:00:00Z" }),
      ev({ id: "synced", fromTuesday: true, start: "2026-12-01T13:00:00Z", end: "2026-12-01T14:00:00Z" }),
      ev({ id: "synced-day", fromTuesday: true, allDay: true, start: "2026-12-02", end: "2026-12-03" }),
    ] },
  ], { now, today: "2026-12-01", timeZone: "Europe/Tallinn" });
  expect(out.map((e) => e.id)).toEqual(["mine"]);
  expect(meetingMinutes(out, "2026-12-01", now)).toBe(60);
});
