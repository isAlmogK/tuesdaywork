import { addDays, weekday } from "./days.ts";

/** The standup report's days around `day`: `from` is the latest
 *  standup day before it, `next` the first after it. days are ISO weekdays (1 = Monday … 7 = Sunday); with none,
 *  7 days back and ahead. */
export function standupWindow(days: number[], day: string): { from: string; next: string } {
  const set = new Set(days.filter((d) => d >= 1 && d <= 7));
  if (set.size === 0) return { from: addDays(day, -7), next: addDays(day, 7) };
  const isDay = (iso: string) => set.has(weekday(iso) + 1);
  let from = addDays(day, -1);
  while (!isDay(from)) from = addDays(from, -1);
  let next = addDays(day, 1);
  while (!isDay(next)) next = addDays(next, 1);
  return { from, next };
}
