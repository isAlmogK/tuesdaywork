import type { TimelineValue } from "@/columns/date/value";
import { addDays, daysBetween, formatMonth, weekStart } from "@/lib/days";

// The Timeline's time axis (spec "Timeline (Gantt)"): Day is 40px a day, Week 16px a day with week labels, Month 4px
// a day with month labels. Days are ISO strings; positions are pixels from the axis's first day.

export const ZOOMS = ["day", "week", "month"] as const;
export type Zoom = (typeof ZOOMS)[number];
export const DEFAULT_ZOOM: Zoom = "week";
export const DAY_WIDTH: Record<Zoom, number> = { day: 40, week: 16, month: 4 };
export const ZOOM_LABELS: Record<Zoom, string> = { day: "Day", week: "Week", month: "Month" };

export function isZoom(value: string | null | undefined): value is Zoom {
  return typeof value === "string" && (ZOOMS as readonly string[]).includes(value);
}

/** Days kept around today, the bars and the shown day: more than a wide screen, so there is always room to scroll. */
const ROOM: Record<Zoom, number> = { day: 90, week: 182, month: 730 };

export interface AxisRange { start: string; end: string }

const monthStart = (iso: string) => `${iso.slice(0, 7)}-01`;
function monthEnd(iso: string): string {
  const [y, m] = iso.split("-").map(Number);
  const next = (m ?? 1) === 12 ? `${(y ?? 1970) + 1}-01-01` : `${y}-${String((m ?? 1) + 1).padStart(2, "0")}-01`;
  return addDays(next, -1);
}
const min = (days: string[]) => days.reduce((a, b) => (b < a ? b : a));
const max = (days: string[]) => days.reduce((a, b) => (b > a ? b : a));

/**
 * The days the axis covers: room either side of today, every bar, and room after `from` (the day at the left edge),
 * from a Monday to a Sunday (Day, Week) or whole months (Month).
 */
export function axisRange({ today, from, values, zoom }: { today: string; from: string | null; values: TimelineValue[]; zoom: Zoom }): AxisRange {
  const room = ROOM[zoom];
  const lo = min([addDays(today, -room), ...(from ? [from] : []), ...values.map((v) => v.from)]);
  const hi = max([addDays(today, room), ...(from ? [addDays(from, room)] : []), ...values.map((v) => v.to)]);
  if (zoom === "month") return { start: monthStart(lo), end: monthEnd(hi) };
  return { start: weekStart(lo), end: addDays(weekStart(hi), 6) };
}

export function axisWidth(range: AxisRange, zoom: Zoom): number {
  return (daysBetween(range.start, range.end) + 1) * DAY_WIDTH[zoom];
}

/** The x of a day's left edge. */
export function dayX(day: string, start: string, zoom: Zoom): number {
  return daysBetween(start, day) * DAY_WIDTH[zoom];
}

/** The day under an x. */
export function dayAtX(x: number, start: string, zoom: Zoom): string {
  return addDays(start, Math.floor(x / DAY_WIDTH[zoom]));
}

/** One label on the axis header: `muted` for weekends in Day zoom. */
export interface Tick { key: string; label: string; x: number; width: number; muted: boolean }

const UTC = { timeZone: "UTC" } as const;
const shortMonth = new Intl.DateTimeFormat("en-US", { month: "short", ...UTC });
const monthDay = new Intl.DateTimeFormat("en-US", { month: "short", day: "numeric", ...UTC });
const asDate = (iso: string) => new Date(`${iso}T00:00:00Z`);

/** Ticks of `size` days (or whole months when size is "month"), clipped to the range. */
function spans(range: AxisRange, zoom: Zoom, size: number | "month" | "year", label: (first: string) => string, muted = (_: string) => false): Tick[] {
  const ticks: Tick[] = [];
  let first = size === "month" ? monthStart(range.start) : size === "year" ? `${range.start.slice(0, 4)}-01-01` : range.start;
  while (first <= range.end) {
    const next = size === "month" ? addDays(monthEnd(first), 1) : size === "year" ? `${Number(first.slice(0, 4)) + 1}-01-01` : addDays(first, size);
    const from = first < range.start ? range.start : first;
    const last = addDays(next, -1);
    const to = last > range.end ? range.end : last;
    ticks.push({
      key: size === "month" ? first.slice(0, 7) : size === "year" ? first.slice(0, 4) : first,
      label: label(first),
      x: dayX(from, range.start, zoom),
      width: (daysBetween(from, to) + 1) * DAY_WIDTH[zoom],
      muted: muted(first),
    });
    first = next;
  }
  return ticks;
}

const weekend = (iso: string) => [0, 6].includes(asDate(iso).getUTCDay());

/** The header's two rows: months over days (Day), months over weeks (Week), years over months (Month). */
export function axisTicks(range: AxisRange, zoom: Zoom): { major: Tick[]; minor: Tick[] } {
  if (zoom === "month") {
    return {
      major: spans(range, zoom, "year", (first) => first.slice(0, 4)),
      minor: spans(range, zoom, "month", (first) => shortMonth.format(asDate(first))),
    };
  }
  const major = spans(range, zoom, "month", (first) => formatMonth(first));
  const minor = zoom === "day"
    ? spans(range, zoom, 1, (day) => String(Number(day.slice(8))), weekend)
    : spans(range, zoom, 7, (monday) => monthDay.format(asDate(monday)));
  return { major, minor };
}
