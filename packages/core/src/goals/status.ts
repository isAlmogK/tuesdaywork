// Pure goal rules (spec 2026-12-20-tuesday-goals-board-design, "Reading progress"): no database, no actions.

/** A goal is on track while its progress is at most this far behind where a straight line says it should be. */
export const PACE_TOLERANCE = 0.1;

export type GoalStatus = "achieved" | "on_track" | "behind" | "overdue" | "dropped";
/** The statuses a person can set by hand; absent means automatic. */
export type GoalOverride = "on_track" | "behind" | "achieved" | "dropped";
export type GoalProblem = "source_missing" | "no_status_column" | "column_missing";

const DAY_MS = 86_400_000;
const utc = (day: string) => Date.parse(`${day}T00:00:00Z`);

/** How far the number has moved from start towards target: 0 at the start, 1 at the target, more past it. Null when
 *  there is no number or target, or the target is the start. A target below the start (bring a number down) works. */
export function goalRatio(v: { current: number | null; target: number | null; start: number }): number | null {
  if (v.current === null || v.target === null || v.target === v.start) return null;
  return Math.max(0, (v.current - v.start) / (v.target - v.start));
}

/** The share of the span from startDay to due that has passed by today, 0 to 1 (YYYY-MM-DD days, UTC). Null without a due date. */
export function goalExpected(v: { startDay: string; due: string | null; today: string }): number | null {
  if (v.due === null) return null;
  const span = (utc(v.due) - utc(v.startDay)) / DAY_MS;
  if (span <= 0) return v.today >= v.due ? 1 : 0;
  const passed = (utc(v.today) - utc(v.startDay)) / DAY_MS;
  return Math.min(1, Math.max(0, passed / span));
}

/**
 * The goal's status. A person's override wins. Otherwise: a problem gives none, done gives achieved, a due date before
 * today gives overdue, a yes-or-no goal (binary) has no pace, and with a due date and a ratio the pace decides between
 * on_track and behind. No due date gives none.
 */
export function goalStatus(v: {
  override: GoalOverride | undefined; problem: GoalProblem | null; done: boolean; binary: boolean;
  ratio: number | null; expected: number | null; due: string | null; today: string;
}): { status: GoalStatus | null; statusAuto: boolean } {
  if (v.override) return { status: v.override, statusAuto: false };
  const auto = (status: GoalStatus | null) => ({ status, statusAuto: true });
  if (v.problem) return auto(null);
  if (v.done) return auto("achieved");
  if (v.due !== null && v.due < v.today) return auto("overdue");
  if (v.binary || v.due === null || v.ratio === null || v.expected === null) return auto(null);
  // A hair of slack so 0.35 against 0.45 - 0.1 is not lost to floating point.
  return auto(v.ratio + 1e-9 >= v.expected - PACE_TOLERANCE ? "on_track" : "behind");
}
