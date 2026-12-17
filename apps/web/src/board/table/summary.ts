import { formatDay } from "@/columns/date/value";
import { formatNumber, numberSettings } from "@/columns/numbers/value";
import { readLabels, type Label } from "@/columns/shared/labels";
import type { Column, Item } from "@/lib/types";

// The footer row of each group: status and priority as a stacked bar of label counts, numbers per the column's
// summary setting, people as everyone's avatars (two or more people), dates as earliest to latest. Other types have none.
export type Summary =
  | { kind: "labels"; segments: { label: Label; count: number }[]; total: number }
  | { kind: "text"; text: string }
  | { kind: "people"; ids: string[] };

export function summarize(column: Column, items: Item[], today: Date = new Date()): Summary | null {
  switch (column.type) {
    case "status":
    case "priority":
      return labelSummary(column, items);
    case "numbers":
      return numberSummary(column, items);
    case "people":
      return peopleSummary(column, items);
    case "date":
      return dateSummary(column, items, today);
    default:
      return null;
  }
}

function labelSummary(column: Column, items: Item[]): Summary | null {
  if (items.length === 0) return null;
  const counts = new Map<string, number>();
  for (const item of items) {
    const value = item.values[column.id];
    if (typeof value === "string") counts.set(value, (counts.get(value) ?? 0) + 1);
  }
  const segments = readLabels(column.settings).map((label) => ({ label, count: counts.get(label.id) ?? 0 })).filter((s) => s.count > 0);
  return { kind: "labels", segments, total: items.length };
}

function numberSummary(column: Column, items: Item[]): Summary | null {
  const settings = numberSettings(column.settings);
  if (settings.summary === "none") return null;
  const values = items.map((i) => i.values[column.id]).filter((v): v is number => typeof v === "number" && Number.isFinite(v));
  if (settings.summary === "count") return { kind: "text", text: String(values.length) };
  if (values.length === 0) return null;
  const sum = values.reduce((total, v) => total + v, 0);
  const result =
    settings.summary === "sum" ? sum
    : settings.summary === "avg" ? sum / values.length
    : settings.summary === "min" ? values.reduce((m, v) => Math.min(m, v))
    : values.reduce((m, v) => Math.max(m, v));
  return { kind: "text", text: formatNumber(result, settings) };
}

function peopleSummary(column: Column, items: Item[]): Summary | null {
  const ids = new Set<string>();
  for (const item of items) {
    const value = item.values[column.id];
    if (Array.isArray(value)) for (const id of value) if (typeof id === "string") ids.add(id);
  }
  // One person on every item says nothing new in each group's footer, so it takes two or more to show.
  return ids.size > 1 ? { kind: "people", ids: [...ids] } : null;
}

function dateSummary(column: Column, items: Item[], today: Date): Summary | null {
  const days = items
    .map((i) => (i.values[column.id] as { date?: unknown } | undefined)?.date)
    .filter((d): d is string => typeof d === "string")
    .sort();
  if (days.length === 0) return null;
  const first = days[0]!;
  const last = days[days.length - 1]!;
  return { kind: "text", text: first === last ? formatDay(first, today) : `${formatDay(first, today)} – ${formatDay(last, today)}` };
}
