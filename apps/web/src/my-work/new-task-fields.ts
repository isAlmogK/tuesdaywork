import { isReadOnlyColumn } from "@/columns/meta";
import type { Column } from "@/lib/types";

/** Column types New task can set: each has a cell editor (or toggle) that works before the item exists. Files are
 *  added after creating; Progress and Item ID are computed. */
const FIELD_TYPES = new Set([
  "people", "status", "priority", "date", "timeline", "dropdown", "tags", "text", "long_text", "numbers", "rating",
  "checkbox", "link", "email", "phone",
]);

/** How many fields show before "More fields". */
export const FIELDS_SHOWN = 5;

/** The board's item columns a person can set when creating an item, in column order. The first Date column is the
 *  due date, so it is one of these rather than a separate input. */
export function settableColumns(columns: Column[]): Column[] {
  return columns
    .filter((c) => c.scope === "item" && FIELD_TYPES.has(c.type) && !isReadOnlyColumn(c))
    .sort((a, b) => a.position - b.position);
}

/** The first FIELDS_SHOWN fields, or all of them; `more` is how many sit behind the toggle. */
export function visibleFields(fields: Column[], showAll: boolean): { shown: Column[]; more: number } {
  return { shown: showAll ? fields : fields.slice(0, FIELDS_SHOWN), more: Math.max(0, fields.length - FIELDS_SHOWN) };
}

const isEmpty = (v: unknown) => v == null || v === "" || v === false || (Array.isArray(v) && v.length === 0);

/** quickAdd's `values`: the fields that hold something, keyed by column id. */
export function fieldValues(fields: Column[], draft: Record<string, unknown>): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const f of fields) if (!isEmpty(draft[f.id])) out[f.id] = draft[f.id];
  return out;
}

const firstPeople = (columns: Column[]) =>
  columns.filter((c) => c.scope === "item" && c.type === "people").sort((a, b) => a.position - b.position)[0];

/** New task starts with me in the board's first People column (it replaces the "Assign to me" checkbox). */
export function peopleDefault(columns: Column[], userId: string): Record<string, unknown> {
  const col = firstPeople(columns);
  return col ? { [col.id]: [userId] } : {};
}

/** quickAdd's assignMe: whether I'm still in that column (always true when the board has none). */
export function assignMeFrom(columns: Column[], draft: Record<string, unknown>, userId: string): boolean {
  const col = firstPeople(columns);
  if (!col) return true;
  const v = draft[col.id];
  return Array.isArray(v) && v.includes(userId);
}

/** The toast's note when Assign to me was on but the task isn't assigned to the user. With a People column that can
 *  only mean it takes one person and someone else was picked. `columns` is null when the board didn't load. */
export function notAssignedNote({ assignMe, assigned, columns }: { assignMe: boolean; assigned: boolean; columns: Column[] | null }): string {
  if (!assignMe || assigned) return "";
  if (!columns) return " (not assigned to you)";
  const people = firstPeople(columns);
  return people ? ` (not assigned to you: ${people.title} takes one person)` : " (not assigned to you: the board has no People column)";
}
