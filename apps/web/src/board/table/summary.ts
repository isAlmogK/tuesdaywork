import { formatDay, formatDuration } from "@/columns/date/value";
import { formatNumber, numberSettings, NUMBER_SUMMARIES, type NumberSummary } from "@/columns/numbers/value";
import { computedValue, numberFormatOf, type ComputedContext } from "@/columns/shared/computed";
import { readLabels, type Label } from "@/columns/shared/labels";
import type { Column, Item } from "@/lib/types";

// The footer row of each group: status and priority as a stacked bar of label counts, numbers per the column's
// summary setting, people as everyone's avatars (two or more people), dates as earliest to latest. Formula and Rollup
// columns are summarised from each item's computed value: numbers like a Numbers column, dates as earliest to latest.
// Other types have none.
export type Summary =
  | { kind: "labels"; segments: { label: Label; count: number }[]; total: number }
  | { kind: "text"; text: string }
  | { kind: "people"; ids: string[] };

const NO_CONTEXT: ComputedContext = { itemColumns: [], subitemColumns: [], subitemsOf: () => [] };

/** `ctx` is what Formula and Rollup columns read (the board's columns and subitems); other types don't need it. */
export function summarize(column: Column, items: Item[], today: Date = new Date(), ctx: ComputedContext = NO_CONTEXT): Summary | null {
  switch (column.type) {
    case "formula":
    case "rollup":
      return computedSummary(column, items, today, ctx);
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

/** Sum, average, smallest or largest of the values; null when there are none. */
function reduceNumbers(values: number[], how: "sum" | "avg" | "min" | "max"): number | null {
  if (values.length === 0) return null;
  const sum = values.reduce((total, v) => total + v, 0);
  return how === "sum" ? sum
    : how === "avg" ? sum / values.length
    : how === "min" ? values.reduce((m, v) => Math.min(m, v))
    : values.reduce((m, v) => Math.max(m, v));
}

function numberSummary(column: Column, items: Item[]): Summary | null {
  const settings = numberSettings(column.settings);
  if (settings.summary === "none") return null;
  const values = items.map((i) => i.values[column.id]).filter((v): v is number => typeof v === "number" && Number.isFinite(v));
  if (settings.summary === "count") return { kind: "text", text: String(values.length) };
  const result = reduceNumbers(values, settings.summary);
  return result === null ? null : { kind: "text", text: formatNumber(result, settings) };
}

/**
 * How a Formula or Rollup column's numbers come together in a group: the column's Group summary setting, else an
 * average, minimum or maximum rollup keeps its function (the largest of the largest), and everything else is summed.
 */
export function computedSummaryKind(column: Column): NumberSummary {
  const own = column.settings.summary;
  if ((NUMBER_SUMMARIES as readonly unknown[]).includes(own)) return own as NumberSummary;
  const fn = column.type === "rollup" ? column.settings.function : null;
  return fn === "avg" || fn === "min" || fn === "max" ? fn : "sum";
}

function computedSummary(column: Column, items: Item[], today: Date, ctx: ComputedContext): Summary | null {
  const how = computedSummaryKind(column);
  if (how === "none") return null;
  const values = items.map((item) => computedValue(column, item, ctx));
  const numbers = values.flatMap((v) => (v?.kind === "number" ? [v.value] : []));
  if (numbers.length > 0) {
    if (how === "count") return { kind: "text", text: String(numbers.length) };
    // Trims floating point noise, as the cells do: 0.1 + 0.2 is 0.3.
    const result = Number(reduceNumbers(numbers, how)!.toPrecision(12));
    // A days rollup without a unit of its own reads "12 days", as its cells do.
    const days = column.type === "rollup" && column.settings.function === "days" && typeof column.settings.unit !== "string";
    return { kind: "text", text: days && Number.isInteger(result) ? formatDuration(result) : formatNumber(result, numberFormatOf(column, ctx)) };
  }
  // Dates and date ranges: the group's earliest day to its latest.
  const days = values.flatMap((v) => (v?.kind === "date" ? [v.value] : v?.kind === "range" ? [v.from, v.to] : [])).sort();
  if (days.length === 0) return null;
  return dayRange(days[0]!, days[days.length - 1]!, today);
}

const dayRange = (first: string, last: string, today: Date): Summary =>
  ({ kind: "text", text: first === last ? formatDay(first, today) : `${formatDay(first, today)} – ${formatDay(last, today)}` });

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
  return dayRange(days[0]!, days[days.length - 1]!, today);
}
