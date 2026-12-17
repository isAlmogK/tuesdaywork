import type { ScheduleTrigger } from "../automation-text.ts";
import { invalid } from "../runtime/errors.ts";
import { addDays, localDay, weekday, zonedTime } from "../my-work/days.ts";

const MINUTE_MS = 60_000;
const HOUR_MS = 3_600_000;

/** The instant when it is `time` ("HH:MM") on `day` in `timeZone`. Offsets change on the hour, so minutes add on. */
export function atLocalTime(day: string, time: string, timeZone: string): Date {
  const [h, m] = time.split(":").map(Number);
  return new Date(zonedTime(day, h ?? 0, timeZone).getTime() + (m ?? 0) * MINUTE_MS);
}

/** 1 = Monday … 7 = Sunday (a schedule's days). */
export const isoWeekday = (day: string) => weekday(day) + 1;

/** The first instant after `after` when the schedule is due, in the team's time zone. */
export function nextScheduleRun(trigger: ScheduleTrigger, after: Date, timeZone: string): Date {
  if (trigger.every === "hours") return new Date(after.getTime() + (trigger.hours ?? 1) * HOUR_MS);
  const today = localDay(after, timeZone);
  const time = trigger.time ?? "09:00";
  for (let i = 0; i <= 7; i++) {
    const day = addDays(today, i);
    if (trigger.every === "week" && !(trigger.days ?? []).includes(isoWeekday(day))) continue;
    const at = atLocalTime(day, time, timeZone);
    if (at.getTime() > after.getTime()) return at;
  }
  throw invalid("A weekly schedule needs at least one day");
}

/** When a date trigger fires for an item dated `date`: `offsetDays` later (negative = before), at `time` local. */
export function dateFireAt(date: string, offsetDays: number, time: string, timeZone: string): Date {
  return atLocalTime(addDays(date, offsetDays), time, timeZone);
}
