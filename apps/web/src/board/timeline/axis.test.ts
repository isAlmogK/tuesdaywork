import { expect, test } from "vitest";
import { axisRange, axisTicks, axisWidth, DAY_WIDTH, dayAtX, dayX, isZoom } from "./axis";

const today = "2026-11-28"; // a Saturday

test("each zoom has its width a day", () => {
  expect(DAY_WIDTH).toEqual({ day: 40, week: 16, month: 4 });
  expect(isZoom("week")).toBe(true);
  expect(isZoom("year")).toBe(false);
  expect(isZoom(null)).toBe(false);
});

test("the axis leaves room around today, from Monday to Sunday (Day, Week) or whole months (Month)", () => {
  expect(axisRange({ today, from: null, values: [], zoom: "day" })).toEqual({ start: "2026-08-24", end: "2027-02-28" });
  expect(axisRange({ today, from: null, values: [], zoom: "week" })).toEqual({ start: "2026-05-25", end: "2027-05-30" });
  expect(axisRange({ today, from: null, values: [], zoom: "month" })).toEqual({ start: "2024-11-01", end: "2028-11-30" });
});

test("the axis reaches every bar and leaves room after the day shown at the left", () => {
  const values = [{ from: "2026-01-05", to: "2026-01-09" }, { from: "2027-06-01", to: "2027-06-10" }];
  expect(axisRange({ today, from: null, values, zoom: "day" })).toEqual({ start: "2026-01-05", end: "2027-06-13" });
  expect(axisRange({ today, from: "2026-12-25", values: [], zoom: "day" })).toEqual({ start: "2026-08-24", end: "2027-03-28" });
  // A far-off day in the link stretches the axis back to it.
  expect(axisRange({ today, from: "2025-01-01", values: [], zoom: "day" }).start).toBe("2024-12-30");
});

test("days and x positions convert both ways, snapping to the day under the point", () => {
  const range = { start: "2026-11-23", end: "2026-12-06" };
  expect(axisWidth(range, "day")).toBe(14 * 40);
  expect(axisWidth(range, "week")).toBe(14 * 16);
  expect(dayX("2026-11-25", range.start, "day")).toBe(80);
  expect(dayX("2026-11-25", range.start, "month")).toBe(8);
  expect(dayAtX(0, range.start, "day")).toBe("2026-11-23");
  expect(dayAtX(79, range.start, "day")).toBe("2026-11-24");
  expect(dayAtX(80, range.start, "day")).toBe("2026-11-25");
  expect(dayAtX(33, range.start, "week")).toBe("2026-11-25");
});

test("Day zoom labels each day under its month; weekends are muted", () => {
  const { major, minor } = axisTicks({ start: "2026-11-23", end: "2026-12-06" }, "day");
  expect(minor).toHaveLength(14);
  expect(minor[0]).toEqual({ key: "2026-11-23", label: "23", x: 0, width: 40, muted: false });
  expect(minor[5]).toMatchObject({ label: "28", x: 200, muted: true });
  expect(minor[8]).toMatchObject({ key: "2026-12-01", label: "1" });
  expect(major).toEqual([
    { key: "2026-11", label: "November 2026", x: 0, width: 320, muted: false },
    { key: "2026-12", label: "December 2026", x: 320, width: 240, muted: false },
  ]);
});

test("Week zoom labels each week by its Monday", () => {
  const { major, minor } = axisTicks({ start: "2026-11-23", end: "2026-12-06" }, "week");
  expect(minor.map((t) => [t.label, t.x, t.width])).toEqual([["Nov 23", 0, 112], ["Nov 30", 112, 112]]);
  expect(major.map((t) => [t.label, t.x, t.width])).toEqual([["November 2026", 0, 128], ["December 2026", 128, 96]]);
});

test("Month zoom labels each month under its year", () => {
  const { major, minor } = axisTicks({ start: "2026-11-01", end: "2027-01-31" }, "month");
  expect(minor.map((t) => [t.label, t.x, t.width])).toEqual([["Nov", 0, 120], ["Dec", 120, 124], ["Jan", 244, 124]]);
  expect(major.map((t) => [t.label, t.x, t.width])).toEqual([["2026", 0, 244], ["2027", 244, 124]]);
});
