import type { DateValue, TimelineValue } from "@/columns/date/value";
import { daysBetween } from "@/lib/days";
import type { Column, Item } from "@/lib/types";

// Where items go on the month grid (spec "Calendar"): a Date column's items are one-day chips; a Timeline column's are
// bars across their days, cut at week ends and stacked in lanes above the day's chips. A day shows MAX_LANES lanes
// and MAX_CHIPS chips; the rest count towards its "+N more", whose popover lists the day's full list.

export const MAX_LANES = 3;
export const MAX_CHIPS = 3;

export type DayEntry = { kind: "day"; item: Item; value: DateValue };
export type RangeEntry = { kind: "range"; item: Item; value: TimelineValue };
export type CalendarEntry = DayEntry | RangeEntry;

/**
 * What screen readers hear for a chip or bar: "Overdue: " and the time when they apply, the name, then its day or
 * range (which the grid shows only by place). One string, so no stray space lands before the comma.
 */
export function chipLabel(entry: CalendarEntry, formatDay: (iso: string) => string, { time, overdue = false }: { time?: string; overdue?: boolean } = {}): string {
  const when = entry.kind === "day"
    ? formatDay(entry.value.date)
    : entry.value.from === entry.value.to ? formatDay(entry.value.from) : `${formatDay(entry.value.from)} to ${formatDay(entry.value.to)}`;
  return `${overdue ? "Overdue: " : ""}${time ? `${time} ` : ""}${entry.item.name}, ${when}`;
}

const DAY = /^\d{4}-\d{2}-\d{2}$/;
const isDay = (v: unknown): v is string => typeof v === "string" && DAY.test(v);

function entryOf(item: Item, column: Column): CalendarEntry | null {
  const raw = item.values[column.id] as Record<string, unknown> | null | undefined;
  if (!raw || typeof raw !== "object") return null;
  if (column.type === "date") {
    if (!isDay(raw.date)) return null;
    return { kind: "day", item, value: typeof raw.time === "string" ? { date: raw.date, time: raw.time } : { date: raw.date } };
  }
  if (!isDay(raw.from) || !isDay(raw.to)) return null;
  const [from, to] = raw.from <= raw.to ? [raw.from, raw.to] : [raw.to, raw.from];
  return { kind: "range", item, value: { from, to } };
}

/** The items with a value in the column (in the given order), and the ones without (the "No date" list). */
export function calendarEntries(items: Item[], column: Column): { entries: CalendarEntry[]; undated: Item[] } {
  const entries: CalendarEntry[] = [];
  const undated: Item[] = [];
  for (const item of items) {
    const entry = entryOf(item, column);
    if (entry) entries.push(entry);
    else undated.push(item);
  }
  return { entries, undated };
}

export function splitDay<T>(list: T[], max: number = MAX_CHIPS): { shown: T[]; more: number } {
  return list.length > max ? { shown: list.slice(0, max), more: list.length - max } : { shown: list, more: 0 };
}

/** One week's piece of a bar: `col` is its first weekday (0 = Monday), `start`..`end` the days it covers here. */
export interface BarSegment { entry: RangeEntry; start: string; end: string; col: number; span: number; lane: number; startsHere: boolean; endsHere: boolean }

/** A day of the week: the chips it shows, its "+N more" count, and everything on it (bars first) for the popover. */
export interface DayLayout { chips: DayEntry[]; more: number; all: CalendarEntry[] }

export interface WeekLayout { bars: BarSegment[]; lanes: number; days: Map<string, DayLayout> }

const timeKey = (entry: DayEntry) => entry.value.time ?? "";

/**
 * Lays out one week (7 ISO days, Monday first). byTime orders a day's chips untimed first, then by time; without it
 * they keep the given order (the view's sort). Bars go in the first free lane, earlier and longer bars first.
 */
export function layoutWeek(week: string[], entries: CalendarEntry[], { byTime }: { byTime: boolean }): WeekLayout {
  const first = week[0]!;
  const last = week[week.length - 1]!;
  const chipsByDay = new Map<string, DayEntry[]>(week.map((d) => [d, []]));
  const pieces: Omit<BarSegment, "lane">[] = [];
  for (const entry of entries) {
    if (entry.kind === "day") {
      chipsByDay.get(entry.value.date)?.push(entry);
      continue;
    }
    const { from, to } = entry.value;
    if (to < first || from > last) continue;
    const start = from < first ? first : from;
    const end = to > last ? last : to;
    pieces.push({ entry, start, end, col: daysBetween(first, start), span: daysBetween(start, end) + 1, startsHere: from >= first, endsHere: to <= last });
  }

  // Stable sort: equal bars keep the view's order.
  pieces.sort((a, b) => a.col - b.col || b.span - a.span);
  const laneEnds: number[] = [];
  const bars: BarSegment[] = pieces.map((piece) => {
    let lane = laneEnds.findIndex((end) => end < piece.col);
    if (lane === -1) lane = laneEnds.length;
    laneEnds[lane] = piece.col + piece.span - 1;
    return { ...piece, lane };
  });

  const days = new Map<string, DayLayout>();
  week.forEach((day, col) => {
    const covering = bars.filter((b) => b.col <= col && col < b.col + b.span).sort((a, b) => a.lane - b.lane);
    let chips = chipsByDay.get(day) ?? [];
    if (byTime) chips = [...chips].sort((a, b) => timeKey(a).localeCompare(timeKey(b)));
    const split = splitDay(chips);
    const hiddenBars = covering.filter((b) => b.lane >= MAX_LANES).length;
    days.set(day, { chips: split.shown, more: split.more + hiddenBars, all: [...covering.map((b) => b.entry), ...chips] });
  });

  return { bars, lanes: laneEnds.length, days };
}
