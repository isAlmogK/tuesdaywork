// packages/core/src/my-work/buckets.ts
import { addDays, weekday } from "./days.ts";

export type BucketKey = "overdue" | "today" | "this_week" | "next_week" | "later" | "no_date";
export const BUCKETS: { key: BucketKey; label: string }[] = [
  { key: "overdue", label: "Overdue" },
  { key: "today", label: "Today" },
  { key: "this_week", label: "This week" },
  { key: "next_week", label: "Next week" },
  { key: "later", label: "Later" },
  { key: "no_date", label: "Without a date" },
];

export function bucketOf(date: string | null, today: string): BucketKey {
  if (!date) return "no_date";
  if (date < today) return "overdue";
  if (date === today) return "today";
  const sunday = addDays(today, 6 - weekday(today));
  if (date <= sunday) return "this_week";
  if (date <= addDays(sunday, 7)) return "next_week";
  return "later";
}

export const UPCOMING_DAYS = 14;
export const upcomingDays = (today: string) => Array.from({ length: UPCOMING_DAYS }, (_, i) => addDays(today, i));
