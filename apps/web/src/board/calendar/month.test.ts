import { expect, test } from "vitest";
import { isMonth, monthMatrix, monthOf, shiftMonth } from "./month";

test("a month is YYYY-MM with a real month number", () => {
  expect(isMonth("2026-12")).toBe(true);
  expect(isMonth("2026-13")).toBe(false);
  expect(isMonth("2026-00")).toBe(false);
  expect(isMonth("2026-1")).toBe(false);
  expect(isMonth("2026-12-01")).toBe(false);
  expect(isMonth(null)).toBe(false);
  expect(monthOf("2026-11-28")).toBe("2026-11");
});

test("shiftMonth crosses years both ways", () => {
  expect(shiftMonth("2026-12", 1)).toBe("2027-01");
  expect(shiftMonth("2027-01", -1)).toBe("2026-12");
  expect(shiftMonth("2026-05", -17)).toBe("2024-12");
  expect(shiftMonth("2026-05", 0)).toBe("2026-05");
});

test("weeks start on Monday and cover the month", () => {
  // December 2026 starts on a Tuesday and ends on a Thursday: 5 weeks.
  const weeks = monthMatrix("2026-12");
  expect(weeks).toHaveLength(5);
  expect(weeks.every((w) => w.length === 7)).toBe(true);
  expect(weeks[0]![0]).toBe("2026-11-30");
  expect(weeks[0]![1]).toBe("2026-12-01");
  expect(weeks[4]![6]).toBe("2027-01-03");
});

test("a month that spills into a sixth week gets 6 weeks", () => {
  // August 2026 starts on a Saturday and has 31 days.
  const weeks = monthMatrix("2026-08");
  expect(weeks).toHaveLength(6);
  expect(weeks[0]![0]).toBe("2026-07-27");
  expect(weeks[5]![6]).toBe("2026-09-06");
});

test("a 4-week February still shows 5 weeks", () => {
  // February 2027 starts on a Monday and has 28 days.
  const weeks = monthMatrix("2027-02");
  expect(weeks).toHaveLength(5);
  expect(weeks[0]![0]).toBe("2027-02-01");
  expect(weeks[3]![6]).toBe("2027-02-28");
  expect(weeks[4]![0]).toBe("2027-03-01");
});

test("leap years have February 29", () => {
  const days = monthMatrix("2028-02").flat();
  expect(days).toContain("2028-02-29");
  expect(monthMatrix("2027-02").flat()).not.toContain("2027-02-29");
});
