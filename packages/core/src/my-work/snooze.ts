// packages/core/src/my-work/snooze.ts
import { addDays, localDay, weekday, zonedTime } from "./days.ts";

export const SNOOZE_PRESETS = ["later_today", "tomorrow", "next_week"] as const;
export type SnoozePreset = (typeof SNOOZE_PRESETS)[number];

/** later_today = +3 hours; tomorrow = 9:00 tomorrow; next_week = 9:00 next Monday (local time). */
export function snoozeUntil(preset: SnoozePreset, now: Date, timeZone: string): Date {
  if (preset === "later_today") return new Date(now.getTime() + 3 * 3_600_000);
  const today = localDay(now, timeZone);
  const day = preset === "tomorrow" ? addDays(today, 1) : addDays(today, 7 - weekday(today));
  return zonedTime(day, 9, timeZone);
}
