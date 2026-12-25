import { readLabels } from "@/columns/shared/labels";
import type { Column } from "@/lib/types";

/** Label names that ask for attention, with or without an emoji after them ("Critical ⚠️" on boards from monday.com). */
const URGENT = /^\s*(critical|urgent|high)\b/i;

/** The flag on a phone's one-line row: the item's priority when it is Critical, Urgent or High, else nothing. */
export function priorityFlag(column: Column | undefined, value: unknown): { name: string; color: string } | null {
  if (!column || typeof value !== "string") return null;
  const label = readLabels(column.settings).find((l) => l.id === value);
  return label && URGENT.test(label.name) ? { name: label.name, color: label.color } : null;
}
