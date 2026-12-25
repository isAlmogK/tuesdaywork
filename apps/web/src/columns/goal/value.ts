import type { GoalProgress } from "@tuesday/core";
import { formatNumber } from "../numbers/value";

/** CellContext.goals is keyed by item and column: one item can hold several Goal cells. */
export const goalKey = (itemId: string, columnId: string) => `${itemId}:${columnId}`;

/** What goalCellText reads: a goal's progress, or a goals.preview answer with the draft's kind. */
export type GoalReading = Pick<GoalProgress, "kind" | "current" | "target" | "done" | "unit" | "unitPosition" | "source" | "problem"> & { start?: number };

/**
 * A counted or summed goal that starts above 0 counts only what came after ("New from today"): its numbers
 * show what was gained, "3 / 15", not the raw "47 / 59". Not one whose target is below its start (a number to bring
 * down): that one reads as it is.
 */
export const countsGained = (p: Pick<GoalReading, "kind" | "start"> & { target?: number | null }): boolean =>
  (p.kind === "count" || p.kind === "sum") && !!p.start && (p.target === null || p.target === undefined || p.target > p.start);

/** What is gone when a goal can't be read. */
function problemText(p: GoalReading): string {
  if (p.problem === "no_status_column") return "No Status column";
  if (p.problem === "column_missing") return "Column deleted";
  if (p.kind === "item") return "Item deleted";
  // A source board that is still there means its group is the part that went.
  return p.source.boardName ? "Group deleted" : "Board deleted";
}

/**
 * The cell's numbers: "14 of 22", "12 / 100", "$4,200 / $10,000", "Done", "1 of 2 targets"; or what is gone. A goal
 * that counts only new ones (countsGained) shows both numbers less its start.
 */
export function goalCellText(p: GoalReading): string {
  if (p.problem) return problemText(p);
  if (p.kind === "item") return p.done ? "Done" : "Not done";
  if (p.kind === "targets") {
    if (!p.target) return "No targets yet";
    return `${p.current ?? 0} of ${p.target} ${p.target === 1 ? "target" : "targets"}`;
  }
  const format = (n: number | null) => (n === null ? "–" : formatNumber(n, { unit: p.unit ?? "", unitPosition: p.unitPosition, decimals: null }));
  if (p.kind === "board_done" || p.kind === "subitems") return `${format(p.current)} of ${format(p.target)}`;
  const by = countsGained(p) ? p.start! : 0;
  const less = (n: number | null) => (n === null ? null : n - by);
  return `${format(less(p.current))} / ${format(less(p.target))}`;
}

/** Where the number comes from: "New sign-ups · Status is Customer", "Pipeline · Won · sum of Deal value". */
export function goalSourceText(p: Pick<GoalProgress, "kind" | "source">): string {
  const s = p.source;
  if (p.kind === "subitems") return "Its own steps";
  if (p.kind === "targets") return "Its own targets";
  if (p.kind === "manual") return "A number you update";
  if (p.kind === "item") return [s.itemName, s.whereText].filter(Boolean).join(" · ");
  if (!s.boardName) return "";
  const what = p.kind === "board_done" ? ["items done"] : p.kind === "count" ? [s.whereText ?? "all items"] : [s.whereText, s.columnTitle ? `sum of ${s.columnTitle}` : null];
  return [s.boardName, s.groupName, ...what].filter(Boolean).join(" · ");
}

/** The bar's fill, a whole percent from 0 to 100 (0 without a ratio). */
export function goalBarPercent(ratio: number | null): number {
  if (ratio === null || !Number.isFinite(ratio)) return 0;
  return Math.round(Math.min(1, Math.max(0, ratio)) * 100);
}

const STATUS_LABELS: Record<NonNullable<GoalProgress["status"]>, { text: string; color: string }> = {
  on_track: { text: "On track", color: "blue" },
  behind: { text: "Behind", color: "orange" },
  overdue: { text: "Overdue", color: "red" },
  achieved: { text: "Achieved", color: "green" },
  dropped: { text: "Dropped", color: "gray" },
};

/** The status pill: the word carries the meaning, the soft label colour repeats it. */
export function goalStatusLabel(status: GoalProgress["status"]): { text: string; color: string } | null {
  return status ? STATUS_LABELS[status] : null;
}
