import type { Column, Item } from "@/lib/types";
import { doneLabelIds, firstStatusColumn } from "../shared/done";

export { firstStatusColumn };

// Progress rule: an item's progress rolls up its subitems using the board's subitem Status column (the lowest
// position not titled "Priority", `firstStatusColumn`) and that column's done rule (see shared/done.ts). No subitems or no subitem status column means an
// empty cell.

/** Percent (0–100) of subitems done in the subitem Status column, or null when there is nothing to roll up. */
export function rollupProgress(subitems: Item[], subitemColumns: Column[]): number | null {
  const column = firstStatusColumn(subitemColumns);
  if (!column || subitems.length === 0) return null;
  const done = doneLabelIds(column);
  const count = subitems.filter((s) => done.has(s.values[column.id] as string)).length;
  return Math.round((count / subitems.length) * 100);
}
