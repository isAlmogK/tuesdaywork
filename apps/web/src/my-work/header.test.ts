import { expect, test } from "vitest";
import { dueTodayCount, showShutdown, viewLabel } from "./header";
import type { GroupBy } from "./types";

const work = (timeZone: string, plannedAt: string | null = null, shutdownAt: string | null = null) => ({ timeZone, plan: { itemIds: null, plannedAt, shutdownAt } });

test("Plan my day before 15:00 with no plan; Shut down once today has a plan", () => {
  const morning = new Date("2026-11-16T09:00:00Z");
  expect(showShutdown(work("UTC"), morning)).toBe(false);
  expect(showShutdown(work("UTC", "2026-11-16T08:30:00.000Z"), morning)).toBe(true);
});

test("switches to Shut down at 15:00 local", () => {
  expect(showShutdown(work("UTC"), new Date("2026-11-16T14:59:00Z"))).toBe(false);
  expect(showShutdown(work("UTC"), new Date("2026-11-16T15:00:00Z"))).toBe(true);
});

test("reads the hour in the user's time zone", () => {
  // 13:00 UTC is 15:00 in Jerusalem (UTC+2 in November) and 08:00 in New York.
  const at = new Date("2026-11-16T13:00:00Z");
  expect(showShutdown(work("Asia/Jerusalem"), at)).toBe(true);
  expect(showShutdown(work("America/New_York"), at)).toBe(false);
});

test("stays on Shut down after shutting down before 15:00 with no plan", () => {
  expect(showShutdown(work("UTC", null, "2026-11-16T10:00:00.000Z"), new Date("2026-11-16T10:30:00Z"))).toBe(true);
});

test("N due today counts the Today section", () => {
  const buckets = [
    { key: "overdue" as const, label: "Overdue", itemIds: ["a"] },
    { key: "today" as const, label: "Today", itemIds: ["b", "c"] },
  ];
  expect(dueTodayCount({ buckets })).toBe(2);
  expect(dueTodayCount({ buckets: [] })).toBe(0);
});

const options: { value: GroupBy; label: string }[] = [{ value: "date", label: "Date" }, { value: "team", label: "Team" }];

test("the View menu's label names the grouping", () => {
  expect(viewLabel("date", options)).toBe("View: Date");
  expect(viewLabel("team", options)).toBe("View: Team");
});

test("the View menu's label is just View when the grouping isn't offered", () => {
  expect(viewLabel("priority", options)).toBe("View");
});
