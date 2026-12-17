import { type Label, readLabels, withLabels } from "@/columns/shared/labels";

/** Status and Priority keep their choices under "labels", Dropdown under "options". */
export const choiceKey = (type: string): "labels" | "options" => (type === "dropdown" ? "options" : "labels");

/**
 * A choice question's column settings after an edit to its labels or options: the whole settings, never just the list.
 * The board's updateColumn sends each key left out as null (removed), so a bare list would drop `multiple`, the done and
 * on-hold labels and the width. A removed choice also leaves the done and on-hold lists (withLabels).
 */
export function editChoices(column: { type: string; settings: Record<string, unknown> }, edit: (choices: Label[]) => Label[]): Record<string, unknown> {
  const key = choiceKey(column.type);
  return withLabels(column.settings, edit(readLabels(column.settings, key)), key);
}
