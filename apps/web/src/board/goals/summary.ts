import { goalStatusLabel } from "@/columns/goal/value";
import type { GoalProgress } from "@/lib/types";

type GoalStatus = NonNullable<GoalProgress["status"]>;

/** One goal card as the chips count it: set up (a value in its Goal column), its status, and whether it has a due date. */
export interface SummaryGoal { connected: boolean; status: GoalProgress["status"]; due: boolean }

/** What a chip filters by: a status, a goal without a due date (so no status), one with neither, or one not set up. */
export type ChipKey = GoalStatus | "no_date" | "no_status" | "not_set_up";

/** A chip above the cards: its words, how many goals it holds and its dot's label colour (null: the neutral dot). */
export interface GoalChip { key: ChipKey | "all"; label: string; count: number; color: string | null }

/** The order of the chips. */
const STATUS_ORDER: GoalStatus[] = ["achieved", "on_track", "behind", "overdue", "dropped"];

/** The chip a goal belongs to. A goal that is not set up is never counted by status. */
export function chipKey(g: SummaryGoal): ChipKey {
  if (!g.connected) return "not_set_up";
  if (g.status) return g.status;
  return g.due ? "no_status" : "no_date";
}

/**
 * The Goals view's chips: "All 5", then one per status that has goals, in the status order, then "No due date",
 * "No status" and "Not set up". Empty ones are left out. Targets aren't goals.
 */
export function goalChips(goals: SummaryGoal[]): GoalChip[] {
  const counts = new Map<ChipKey, number>();
  for (const g of goals) counts.set(chipKey(g), (counts.get(chipKey(g)) ?? 0) + 1);
  const chips: GoalChip[] = [{ key: "all", label: "All", count: goals.length, color: null }];
  const add = (key: ChipKey, label: string, color: string | null) => {
    const count = counts.get(key) ?? 0;
    if (count > 0) chips.push({ key, label, count, color });
  };
  for (const status of STATUS_ORDER) {
    const label = goalStatusLabel(status)!;
    add(status, label.text, label.color);
  }
  add("no_date", "No due date", null);
  add("no_status", "No status", null);
  add("not_set_up", "Not set up", null);
  return chips;
}
