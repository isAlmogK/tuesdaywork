import { expect, test } from "vitest";
import { bannerKey, isoWeekday, isStandupDay, pickDays, WEEKDAYS } from "./standup-days";

test("standup days", () => {
  expect(WEEKDAYS.map((d) => d.short).join("")).toBe("MTWTFSS");
  expect(WEEKDAYS[0]).toEqual({ day: 1, short: "M", name: "Monday" });
  expect(isoWeekday("2026-11-30")).toBe(1); // Monday
  expect(isoWeekday("2026-12-06")).toBe(7); // Sunday
  expect(isStandupDay([1, 3], "2026-12-02")).toBe(true);
  expect(isStandupDay([1, 3], "2026-12-01")).toBe(false);
  expect(pickDays([[], [2, 4], [1]])).toEqual([2, 4]);
  expect(pickDays([[], []])).toEqual([]);
  expect(bannerKey("2026-12-02")).toBe("tuesday:standup-banner:2026-12-02");
});
