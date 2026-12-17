import { addDays } from "@/lib/days";
import { shiftMonth } from "./month";
import type { CalendarEntry, DayEntry } from "./place";

// The phone Calendar (spec "Mobile (below 768px)"): an agenda of the shown month's days that have items, today first
// when it is in the month. A Timeline value shows on each of its days in the month, before the day's Date items.

export interface AgendaDay { day: string; entries: CalendarEntry[] }

const timeKey = (entry: DayEntry) => entry.value.time ?? "";

export function agendaDays(month: string, entries: CalendarEntry[], { today, byTime }: { today: string; byTime: boolean }): AgendaDay[] {
  const next = `${shiftMonth(month, 1)}-01`;
  const list: AgendaDay[] = [];
  for (let day = `${month}-01`; day < next; day = addDays(day, 1)) {
    const ranges = entries.filter((e) => e.kind === "range" && e.value.from <= day && day <= e.value.to);
    let chips = entries.filter((e): e is DayEntry => e.kind === "day" && e.value.date === day);
    if (byTime) chips = [...chips].sort((a, b) => timeKey(a).localeCompare(timeKey(b)));
    if (ranges.length || chips.length) list.push({ day, entries: [...ranges, ...chips] });
  }
  const at = list.findIndex((d) => d.day === today);
  if (at > 0) list.unshift(...list.splice(at, 1));
  return list;
}

const weekday = new Intl.DateTimeFormat("en-US", { weekday: "long", timeZone: "UTC" });
const monthName = new Intl.DateTimeFormat("en-US", { month: "long", timeZone: "UTC" });

/** "Saturday 28 November": the agenda's day headings and the add-on-a-day button's name. */
export function formatDayName(iso: string): string {
  const date = new Date(`${iso}T00:00:00Z`);
  return `${weekday.format(date)} ${date.getUTCDate()} ${monthName.format(date)}`;
}
