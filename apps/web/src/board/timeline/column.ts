import type { Column } from "@/lib/types";

/** What the toolbar's Timeline column picker offers: the board's item Timeline columns, in board order. */
export function timelineColumns(columns: Column[]): Column[] {
  return columns.filter((c) => c.scope === "item" && c.type === "timeline").sort((a, b) => a.position - b.position);
}

/**
 * The column the Timeline shows: the chosen one while it is a Timeline column, else the first. `cal` is shared with
 * the Calendar, so a Date column picked there falls back here (spec: Date columns aren't offered in v1).
 */
export function timelineColumn(columns: Column[], chosen: string | null): Column | undefined {
  const options = timelineColumns(columns);
  return options.find((c) => c.id === chosen) ?? options[0];
}
