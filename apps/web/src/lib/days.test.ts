import { expect, test } from "vitest";
import { addDays, daysBetween, formatMonth, fromIso, toIsoDay, weekStart } from "./days";

test("toIsoDay uses the local calendar day", () => {
  expect(toIsoDay(new Date(2026, 10, 14, 23, 30))).toBe("2026-11-14");
  expect(toIsoDay(new Date(2026, 0, 5))).toBe("2026-01-05");
});

test("addDays crosses months and years", () => {
  expect(addDays("2026-11-14", 3)).toBe("2026-11-17");
  expect(addDays("2026-12-30", 3)).toBe("2027-01-02");
  expect(addDays("2026-03-01", -1)).toBe("2026-02-28");
});

test("weekStart is the Monday of the week", () => {
  expect(weekStart("2026-11-14")).toBe("2026-11-09"); // a Saturday
  expect(weekStart("2026-11-09")).toBe("2026-11-09"); // a Monday
  expect(weekStart("2026-11-15")).toBe("2026-11-09"); // a Sunday
  expect(weekStart("2027-01-01")).toBe("2026-12-28");
});

test("daysBetween and formatMonth", () => {
  expect(daysBetween("2026-11-01", "2026-11-10")).toBe(9);
  expect(formatMonth("2026-11")).toBe("November 2026");
  expect(formatMonth("2026-11-20")).toBe("November 2026");
});

test("fromIso is the local midnight of a day, the inverse of toIsoDay", () => {
  const d = fromIso("2026-12-31");
  expect([d.getFullYear(), d.getMonth(), d.getDate(), d.getHours()]).toEqual([2026, 11, 31, 0]);
  expect(toIsoDay(fromIso("2026-03-01"))).toBe("2026-03-01");
});
