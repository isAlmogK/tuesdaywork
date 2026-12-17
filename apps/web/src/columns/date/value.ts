import { daysBetween, fromIso } from "@/lib/days";
import { fail, ok, type Parsed } from "../shared/parse";

export interface DateValue { date: string; time?: string }
export interface TimelineValue { from: string; to: string }

const DATE = /^\d{4}-\d{2}-\d{2}$/;
const TIME = /^\d{2}:\d{2}$/;

export function formatDay(iso: string, today: Date = new Date()): string {
  const date = fromIso(iso);
  const sameYear = date.getFullYear() === today.getFullYear();
  return new Intl.DateTimeFormat("en-US", { month: "short", day: "numeric", ...(sameYear ? {} : { year: "numeric" }) }).format(date);
}

export function formatDateValue(value: DateValue, today: Date = new Date(), withTime = true): string {
  return withTime && value.time ? `${formatDay(value.date, today)}, ${value.time}` : formatDay(value.date, today);
}

export function parseDateValue(date: string, time: string): Parsed<DateValue> {
  const d = date.trim();
  const t = time.trim();
  if (!d) return t ? fail("Pick a date for this time") : ok(null);
  if (!DATE.test(d)) return fail("Use a date like 2026-11-14");
  if (t && !TIME.test(t)) return fail("Use a time like 14:30");
  return ok(t ? { date: d, time: t } : { date: d });
}

export function formatTimeline(value: TimelineValue, today: Date = new Date()): string {
  return `${formatDay(value.from, today)} – ${formatDay(value.to, today)}`;
}

export function parseTimeline(from: string, to: string): Parsed<TimelineValue> {
  const f = from.trim();
  const t = to.trim();
  if (!f && !t) return ok(null);
  if (!f || !t) return fail("Pick both a start and an end date");
  if (!DATE.test(f) || !DATE.test(t)) return fail("Use dates like 2026-11-14");
  if (f > t) return fail("The start must be on or before the end");
  return ok({ from: f, to: t });
}

export interface DateSettings { includeTime: boolean; highlightOverdue: boolean }

/** Same defaults as core: no time, overdue dates in red. */
export function dateSettings(settings: Record<string, unknown>): DateSettings {
  return { includeTime: settings.includeTime === true, highlightOverdue: settings.highlightOverdue !== false };
}

/** Overdue: the day is before today (YYYY-MM-DD) and the item isn't done. */
export function isOverdue(value: DateValue | undefined, today: string, done: boolean): boolean {
  return value !== undefined && !done && value.date < today;
}

/** Days in a timeline, both ends included. */
export function timelineDays(value: TimelineValue): number {
  return daysBetween(value.from, value.to) + 1;
}

export function formatDuration(days: number): string {
  return days === 1 ? "1 day" : `${days} days`;
}

/** How much of a timeline has passed by `today` (YYYY-MM-DD), 0–1; the start day counts as passed. */
export function timelineProgress(value: TimelineValue, today: string): number {
  if (today < value.from) return 0;
  if (today >= value.to) return 1;
  return (daysBetween(value.from, today) + 1) / timelineDays(value);
}

const MONTH_DAY = new Intl.DateTimeFormat("en-US", { month: "short", day: "numeric" });
const MONTH_DAY_YEAR = new Intl.DateTimeFormat("en-US", { month: "short", day: "numeric", year: "numeric" });

/** "Dec 8 – 12", "Nov 28 – Dec 4", "Dec 8"; with the year when either end isn't this year. */
export function formatTimelineShort(value: TimelineValue, today: Date = new Date()): string {
  const f = fromIso(value.from);
  const t = fromIso(value.to);
  const thisYear = f.getFullYear() === today.getFullYear() && t.getFullYear() === today.getFullYear();
  const sameMonth = f.getFullYear() === t.getFullYear() && f.getMonth() === t.getMonth();
  if (value.from === value.to) return (thisYear ? MONTH_DAY : MONTH_DAY_YEAR).format(f);
  if (thisYear) return sameMonth ? `${MONTH_DAY.format(f)} – ${t.getDate()}` : `${MONTH_DAY.format(f)} – ${MONTH_DAY.format(t)}`;
  if (sameMonth) return `${MONTH_DAY.format(f)} – ${t.getDate()}, ${t.getFullYear()}`;
  return `${MONTH_DAY_YEAR.format(f)} – ${MONTH_DAY_YEAR.format(t)}`;
}

/** The range after clicking `day` in the editor's calendar. */
export function nextTimelineRange(current: { from: string; to?: string } | null, day: string): { from: string; to?: string } {
  if (!current || current.to !== undefined) return { from: day };
  if (day < current.from) return { from: day };
  return { from: current.from, to: day };
}

/** The range the editor's calendar draws: a start alone is one day, so the picked day shows before the end is picked. */
export function shownTimelineRange(current: { from: string; to?: string } | null): { from: string; to: string } | null {
  return current ? { from: current.from, to: current.to ?? current.from } : null;
}
