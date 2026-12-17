import { expect, test } from "vitest";
import { atLocalTime, dateFireAt, isoWeekday, nextScheduleRun } from "../src/automations/time.ts";

const iso = (d: Date) => d.toISOString();

test("atLocalTime handles minutes and both sides of a daylight-saving change", () => {
  // New York: EST (UTC-5) until 2026-03-08 02:00, then EDT (UTC-4).
  expect(iso(atLocalTime("2026-03-07", "09:30", "America/New_York"))).toBe("2026-03-07T14:30:00.000Z");
  expect(iso(atLocalTime("2026-03-08", "09:30", "America/New_York"))).toBe("2026-03-08T13:30:00.000Z");
  // London: BST (UTC+1) until 2026-10-25 02:00, then GMT.
  expect(iso(atLocalTime("2026-10-24", "09:00", "Europe/London"))).toBe("2026-10-24T08:00:00.000Z");
  expect(iso(atLocalTime("2026-10-26", "09:00", "Europe/London"))).toBe("2026-10-26T09:00:00.000Z");
  expect(iso(atLocalTime("2026-05-01", "00:05", "UTC"))).toBe("2026-05-01T00:05:00.000Z");
});

test("isoWeekday is 1 for Monday and 7 for Sunday", () => {
  expect(isoWeekday("2026-11-16")).toBe(1);
  expect(isoWeekday("2026-11-15")).toBe(7);
});

test("daily schedules stay at 09:00 local across the DST change", () => {
  const t = { type: "schedule" as const, every: "day" as const, time: "09:00" };
  const first = nextScheduleRun(t, new Date("2026-03-07T12:00:00Z"), "America/New_York");
  expect(iso(first)).toBe("2026-03-07T14:00:00.000Z");
  expect(iso(nextScheduleRun(t, first, "America/New_York"))).toBe("2026-03-08T13:00:00.000Z");
});

test("weekly schedules pick the next listed weekday, later the same day included", () => {
  const t = { type: "schedule" as const, every: "week" as const, days: [1, 5], time: "09:00" };
  // Monday 2026-11-16 08:00 UTC: today at 09:00 is still ahead.
  expect(iso(nextScheduleRun(t, new Date("2026-11-16T08:00:00Z"), "UTC"))).toBe("2026-11-16T09:00:00.000Z");
  expect(iso(nextScheduleRun(t, new Date("2026-11-16T09:00:00Z"), "UTC"))).toBe("2026-11-20T09:00:00.000Z");
  expect(iso(nextScheduleRun(t, new Date("2026-11-20T10:00:00Z"), "UTC"))).toBe("2026-11-23T09:00:00.000Z");
});

test("hourly schedules add hours", () => {
  const t = { type: "schedule" as const, every: "hours" as const, hours: 3 };
  expect(iso(nextScheduleRun(t, new Date("2026-11-16T08:15:00Z"), "Asia/Tokyo"))).toBe("2026-11-16T11:15:00.000Z");
});

test("a date trigger fires on the date plus the offset, at the rule's local time", () => {
  expect(iso(dateFireAt("2026-10-25", -1, "09:00", "Europe/London"))).toBe("2026-10-24T08:00:00.000Z");
  expect(iso(dateFireAt("2026-10-25", 1, "09:00", "Europe/London"))).toBe("2026-10-26T09:00:00.000Z");
  expect(iso(dateFireAt("2026-03-08", 0, "09:00", "America/New_York"))).toBe("2026-03-08T13:00:00.000Z");
});
