import type { DateValue, TimelineValue } from "@/columns/date/value";
import { addDays, daysBetween } from "@/lib/days";

// What a drag on the Calendar writes (spec "Shared ground", Writes): a Date keeps its time on its new day, a Timeline
// moves both ends by the same days, and resizing changes one end without ever letting `to` fall before `from`.

export function moveDate(value: DateValue, days: number): DateValue {
  return { ...value, date: addDays(value.date, days) };
}

export function shiftRange(value: TimelineValue, days: number): TimelineValue {
  return { from: addDays(value.from, days), to: addDays(value.to, days) };
}

/** One end moves to `day`; past the other end, the range shrinks to that one day. */
export function resizeRange(value: TimelineValue, end: "from" | "to", day: string): TimelineValue {
  if (end === "from") return { from: day > value.to ? value.to : day, to: value.to };
  return { from: value.from, to: day < value.from ? value.from : day };
}

/** A chip or bar picked up on `grabbed` (the day under the pointer), by its body (move) or one of its ends. */
export interface DragSource { mode: "move" | "from" | "to"; value: DateValue | TimelineValue; grabbed: string }

const isRange = (value: DateValue | TimelineValue): value is TimelineValue => "from" in value;

/** The value a drop on `day` writes, or null when the drop changes nothing. */
export function dropValue(source: DragSource, day: string): DateValue | TimelineValue | null {
  const { value, mode, grabbed } = source;
  if (mode !== "move") {
    if (!isRange(value)) return null;
    const next = resizeRange(value, mode, day);
    return next.from === value.from && next.to === value.to ? null : next;
  }
  const days = daysBetween(grabbed, day);
  if (days === 0) return null;
  return isRange(value) ? shiftRange(value, days) : moveDate(value, days);
}

/** The value that puts an item on one day: a Date on that day, or a Timeline of that one day (No date drops, add on a day). */
export function valueOnDay(type: string, day: string): DateValue | TimelineValue {
  return type === "date" ? { date: day } : { from: day, to: day };
}
