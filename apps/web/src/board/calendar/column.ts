import type { Column } from "@/lib/types";

const CALENDAR_TYPES = new Set(["date", "timeline"]);

/** What the toolbar's Date column picker offers: the board's item Date and Timeline columns, in board order. */
export function calendarColumns(columns: Column[]): Column[] {
  return columns.filter((c) => c.scope === "item" && CALENDAR_TYPES.has(c.type)).sort((a, b) => a.position - b.position);
}

/** The column the Calendar shows: the chosen one while it fits, else the first Date column, else the first Timeline. */
export function calendarColumn(columns: Column[], chosen: string | null): Column | undefined {
  const options = calendarColumns(columns);
  return options.find((c) => c.id === chosen) ?? options.find((c) => c.type === "date") ?? options[0];
}
