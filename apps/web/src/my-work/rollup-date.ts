import type { Column } from "@/lib/types";

/** A My Work row whose date came from a Rollup over subitems (spec 2026-12-01-tuesday-my-work-focus-today) shows it
 *  read-only, drawn as the board draws a Timeline (a range) or a Date (a day). The row's own `values` don't hold it: the
 *  server worked it out from the subitems. Null when the column isn't a Rollup or there is no date. */
export function rollupDateView(
  item: { date: string | null; dateStart: string | null }, column: Column,
): { column: Column; value: unknown } | null {
  if (column.type !== "rollup" || !item.date) return null;
  return item.dateStart
    ? { column: { ...column, type: "timeline", settings: {} }, value: { from: item.dateStart, to: item.date } }
    : { column: { ...column, type: "date", settings: {} }, value: { date: item.date } };
}
