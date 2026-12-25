import { expect, test } from "vitest";
import { goalExpected, goalRatio, goalStatus } from "../src/goals/status.ts";

test("ratio runs from start to target, in either direction", () => {
  expect(goalRatio({ current: 25, target: 100, start: 0 })).toBe(0.25);
  expect(goalRatio({ current: 60, target: 20, start: 100 })).toBe(0.5);
  expect(goalRatio({ current: 3, target: 3, start: 3 })).toBeNull();
  expect(goalRatio({ current: null, target: 10, start: 0 })).toBeNull();
});

test("expected is the share of the span that has passed, clamped", () => {
  expect(goalExpected({ startDay: "2026-01-01", due: "2026-01-11", today: "2026-01-06" })).toBe(0.5);
  expect(goalExpected({ startDay: "2026-01-01", due: "2026-01-11", today: "2025-12-01" })).toBe(0);
  expect(goalExpected({ startDay: "2026-01-01", due: "2026-01-11", today: "2026-02-01" })).toBe(1);
  expect(goalExpected({ startDay: "2026-01-11", due: "2026-01-11", today: "2026-01-11" })).toBe(1);
  expect(goalExpected({ startDay: "2026-01-01", due: null, today: "2026-01-06" })).toBeNull();
});

test("status: override, problem, achieved, overdue, pace, yes-or-no, no date", () => {
  const base = { override: undefined, problem: null, done: false, binary: false, ratio: 0.4, expected: 0.45, due: "2026-06-30", today: "2026-03-01" } as const;
  expect(goalStatus({ ...base, override: "dropped" })).toEqual({ status: "dropped", statusAuto: false });
  expect(goalStatus({ ...base, problem: "source_missing" })).toEqual({ status: null, statusAuto: true });
  expect(goalStatus({ ...base, done: true })).toEqual({ status: "achieved", statusAuto: true });
  expect(goalStatus({ ...base, today: "2026-07-01" })).toEqual({ status: "overdue", statusAuto: true });
  expect(goalStatus(base)).toEqual({ status: "on_track", statusAuto: true });
  expect(goalStatus({ ...base, ratio: 0.3 })).toEqual({ status: "behind", statusAuto: true });
  expect(goalStatus({ ...base, binary: true, ratio: 0 })).toEqual({ status: null, statusAuto: true });
  expect(goalStatus({ ...base, due: null, expected: null })).toEqual({ status: null, statusAuto: true });
});
