import { goalBarPercent, goalStatusLabel } from "@/columns/goal/value";
import type { BoardGoal } from "@/lib/types";

/** Where a goal that counts this board opens: its item on the board it is on. */
export const boardGoalHref = (g: BoardGoal) => `/boards/${g.boardId}?item=${g.itemId}`;

/** A counting goal's progress in a word: "Done", "42%", or nothing when it can't be worked out (a source that is gone). */
export function boardGoalPercent(g: BoardGoal): string {
  if (g.done) return "Done";
  if (g.problem || g.ratio === null) return "";
  return `${goalBarPercent(g.ratio)}%`;
}

/** The filled share of a counting goal's small ring, 0 to 1. */
export function boardGoalShare(g: BoardGoal): number {
  if (g.done) return 1;
  return g.problem ? 0 : goalBarPercent(g.ratio) / 100;
}

/** The goal's status colour name (the ring's), or null for the neutral muted ink. */
export const boardGoalColor = (g: BoardGoal): string | null => goalStatusLabel(g.status)?.color ?? null;

/** What the header chip says for several goals. */
export const boardGoalsCount = (n: number) => `${n} goals`;

/** What a screen reader hears for one goal: "Counts toward 100K ARR, 42%, on Goals". */
export function boardGoalLabel(g: BoardGoal): string {
  const percent = boardGoalPercent(g);
  return `Counts toward ${g.name}${percent ? `, ${percent}` : ""}, on ${g.boardName}`;
}
