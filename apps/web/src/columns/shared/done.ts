import type { Column, Item } from "@/lib/types";
import { readLabels, type Label } from "./labels";

// The done rule (progress rollups, overdue dates, the "overdue" filter, My Work), as in core's doneLabelIds
// (packages/core/src/my-work/assignment.ts): the column's doneLabelIds list when set ([] means none); else the older
// doneLabelId when it names one of its labels; otherwise labels named "Done" (any case); otherwise green labels.
// The set keeps label order, so its first entry is the label to set when marking an item done.

const isNamedDone = (label: Label) => label.name.trim().toLowerCase() === "done";

/** A status column titled "Priority" (boards copied from monday often have one): the priority, not the status. As
 *  core's `statusColumnOf` / `priorityColumnOf` (packages/core/src/my-work/assignment.ts). */
export const isTitledPriority = (column: Column) => column.type === "status" && column.title.trim().toLowerCase() === "priority";

/** The Status column: the first status column (lowest position) not titled "Priority". */
export function firstStatusColumn(columns: Column[]): Column | undefined {
  return columns.filter((c) => c.type === "status" && !isTitledPriority(c)).sort((a, b) => a.position - b.position)[0];
}

export function doneLabelIds(column: Column): Set<string> {
  const labels = readLabels(column.settings);
  const list = column.settings.doneLabelIds;
  if (Array.isArray(list)) return new Set(labels.filter((l) => list.includes(l.id)).map((l) => l.id));
  const chosen = column.settings.doneLabelId;
  if (typeof chosen === "string" && labels.some((l) => l.id === chosen)) return new Set([chosen]);
  const named = labels.filter(isNamedDone);
  return new Set((named.length ? named : labels.filter((l) => l.color === "green")).map((l) => l.id));
}

/** Done when the item's value in the Status column of its scope (`firstStatusColumn`) is a done label. */
export function isItemDone(item: Item, columns: Column[]): boolean {
  const column = firstStatusColumn(columns);
  if (!column) return false;
  const value = item.values[column.id];
  return typeof value === "string" && doneLabelIds(column).has(value);
}
