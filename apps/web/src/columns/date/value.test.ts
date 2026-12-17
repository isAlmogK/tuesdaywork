import { describe, expect, it, test } from "vitest";
import { dateSettings, formatDateValue, formatDay, formatDuration, formatTimeline, formatTimelineShort, isOverdue, nextTimelineRange, parseDateValue, shownTimelineRange, parseTimeline, timelineDays, timelineProgress } from "./value";

const today = new Date(2026, 10, 14);

test("days in the current year omit the year", () => {
  expect(formatDay("2026-11-14", today)).toBe("Nov 14");
  expect(formatDay("2027-01-03", today)).toBe("Jan 3, 2027");
  expect(formatDateValue({ date: "2026-11-14", time: "14:30" }, today)).toBe("Nov 14, 14:30");
  expect(formatTimeline({ from: "2026-11-14", to: "2026-11-20" }, today)).toBe("Nov 14 – Nov 20");
});

test("parseDateValue accepts a date with an optional time", () => {
  expect(parseDateValue("2026-11-14", "")).toEqual({ ok: true, value: { date: "2026-11-14" } });
  expect(parseDateValue("2026-11-14", "09:05")).toEqual({ ok: true, value: { date: "2026-11-14", time: "09:05" } });
  expect(parseDateValue("", "")).toEqual({ ok: true, value: null });
  expect(parseDateValue("", "09:05").ok).toBe(false);
  expect(parseDateValue("14/11/2026", "").ok).toBe(false);
});

test("parseTimeline needs both ends in order", () => {
  expect(parseTimeline("2026-11-14", "2026-11-20")).toEqual({ ok: true, value: { from: "2026-11-14", to: "2026-11-20" } });
  expect(parseTimeline("", "")).toEqual({ ok: true, value: null });
  expect(parseTimeline("2026-11-14", "").ok).toBe(false);
  expect(parseTimeline("2026-11-20", "2026-11-14").ok).toBe(false);
});

test("the time shows only when asked", () => {
  const today = new Date(2026, 10, 14);
  expect(formatDateValue({ date: "2026-11-20", time: "09:30" }, today)).toBe("Nov 20, 09:30");
  expect(formatDateValue({ date: "2026-11-20", time: "09:30" }, today, false)).toBe("Nov 20");
});

test("date settings default to no time and overdue highlighting on", () => {
  expect(dateSettings({})).toEqual({ includeTime: false, highlightOverdue: true });
  expect(dateSettings({ includeTime: true, highlightOverdue: false })).toEqual({ includeTime: true, highlightOverdue: false });
});

test("a date is overdue when its day has passed and the item isn't done", () => {
  expect(isOverdue({ date: "2026-11-13" }, "2026-11-14", false)).toBe(true);
  expect(isOverdue({ date: "2026-11-14" }, "2026-11-14", false)).toBe(false);
  expect(isOverdue({ date: "2026-11-13" }, "2026-11-14", true)).toBe(false);
  expect(isOverdue(undefined, "2026-11-14", false)).toBe(false);
});

test("a timeline's duration counts both ends", () => {
  expect(timelineDays({ from: "2026-11-01", to: "2026-11-10" })).toBe(10);
  expect(timelineDays({ from: "2026-11-01", to: "2026-11-01" })).toBe(1);
  expect(formatDuration(1)).toBe("1 day");
  expect(formatDuration(10)).toBe("10 days");
});

describe("timelineProgress", () => {
  const v = { from: "2026-12-01", to: "2026-12-04" }; // 4 days
  it("is 0 before the start", () => expect(timelineProgress(v, "2026-11-30")).toBe(0));
  it("counts the start day as elapsed", () => expect(timelineProgress(v, "2026-12-01")).toBe(0.25));
  it("is part way in the middle", () => expect(timelineProgress(v, "2026-12-02")).toBe(0.5));
  it("is 1 on the end day and after", () => {
    expect(timelineProgress(v, "2026-12-04")).toBe(1);
    expect(timelineProgress(v, "2027-01-10")).toBe(1);
  });
  it("a one-day range is 0 before and 1 on the day", () => {
    expect(timelineProgress({ from: "2026-12-08", to: "2026-12-08" }, "2026-12-07")).toBe(0);
    expect(timelineProgress({ from: "2026-12-08", to: "2026-12-08" }, "2026-12-08")).toBe(1);
  });
});

describe("formatTimelineShort", () => {
  const today = new Date(2026, 11, 1);
  it("same month this year", () => expect(formatTimelineShort({ from: "2026-12-08", to: "2026-12-12" }, today)).toBe("Dec 8 – 12"));
  it("two months this year", () => expect(formatTimelineShort({ from: "2026-11-28", to: "2026-12-04" }, today)).toBe("Nov 28 – Dec 4"));
  it("one day", () => expect(formatTimelineShort({ from: "2026-12-08", to: "2026-12-08" }, today)).toBe("Dec 8"));
  it("across years", () => expect(formatTimelineShort({ from: "2026-12-28", to: "2027-01-03" }, today)).toBe("Dec 28, 2026 – Jan 3, 2027"));
  it("same month in another year", () => expect(formatTimelineShort({ from: "2027-03-03", to: "2027-03-09" }, today)).toBe("Mar 3 – 9, 2027"));
  it("one day in another year", () => expect(formatTimelineShort({ from: "2027-03-03", to: "2027-03-03" }, today)).toBe("Mar 3, 2027"));
});

describe("nextTimelineRange", () => {
  it("starts a range from nothing", () => expect(nextTimelineRange(null, "2026-12-08")).toEqual({ from: "2026-12-08" }));
  it("a later day ends it", () => expect(nextTimelineRange({ from: "2026-12-08" }, "2026-12-12")).toEqual({ from: "2026-12-08", to: "2026-12-12" }));
  it("the start day again makes one day", () => expect(nextTimelineRange({ from: "2026-12-08" }, "2026-12-08")).toEqual({ from: "2026-12-08", to: "2026-12-08" }));
  it("an earlier day becomes the new start", () => expect(nextTimelineRange({ from: "2026-12-08" }, "2026-12-01")).toEqual({ from: "2026-12-01" }));
  it("a click after a full range starts a new one", () =>
    expect(nextTimelineRange({ from: "2026-12-08", to: "2026-12-12" }, "2026-12-20")).toEqual({ from: "2026-12-20" }));
});

describe("shownTimelineRange", () => {
  it("shows nothing before a pick", () => expect(shownTimelineRange(null)).toBeNull());
  // A start alone is drawn as a one-day range, so the picked day is filled before an end is chosen.
  it("shows a start alone as one day", () => expect(shownTimelineRange({ from: "2026-12-01" })).toEqual({ from: "2026-12-01", to: "2026-12-01" }));
  it("shows a full range as it is", () =>
    expect(shownTimelineRange({ from: "2026-12-01", to: "2026-12-05" })).toEqual({ from: "2026-12-01", to: "2026-12-05" }));
});
