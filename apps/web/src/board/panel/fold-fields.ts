import { isPriorityLike } from "@/columns/shared/priority-like";
import type { Column } from "@/lib/types";

/** No value: null, empty text, an empty list or an empty object. */
export const isEmptyValue = (v: unknown) =>
  v == null || v === "" || (Array.isArray(v) && v.length === 0) || (typeof v === "object" && !Array.isArray(v) && Object.keys(v as object).length === 0);

/** Fewer than this many empty fields aren't worth a button: they just show. */
const MIN_FOLD = 4;

/**
 * The item panel's fields: those with a value show, plus the first Status (not one titled Priority), People and Date
 * columns whether set or not. The rest fold behind "Show N more fields", unless there are only a few of them.
 */
export function foldFields(columns: Column[], values: Record<string, unknown>): { shown: Column[]; folded: Column[] } {
  const first = (test: (c: Column) => boolean) => columns.find(test)?.id;
  const keep = new Set([first((c) => c.type === "status" && !isPriorityLike(c)), first((c) => c.type === "people"), first((c) => c.type === "date")]);
  const shown = columns.filter((c) => keep.has(c.id) || !isEmptyValue(values[c.id]));
  const folded = columns.filter((c) => !shown.includes(c));
  return folded.length < MIN_FOLD ? { shown: columns, folded: [] } : { shown, folded };
}
