import { createHash } from "node:crypto";
import { bucketOf } from "../my-work/buckets.ts";
import type { GoogleEvent, GoogleEventBody } from "./types.ts";

export const eventIdFor = (syncId: string, itemId: string) => `t${createHash("sha256").update(`${syncId}:${itemId}`).digest("hex")}`;

const nextDay = (day: string) => new Date(Date.parse(`${day}T00:00:00Z`) + 86_400_000).toISOString().slice(0, 10);
/** A wall-clock "YYYY-MM-DDTHH:MM:00" plus minutes, as wall-clock (no zone maths: Google applies timeZone). */
const addMinutes = (local: string, minutes: number) => new Date(Date.parse(`${local}Z`) + minutes * 60_000).toISOString().slice(0, 19);

export interface EventInput {
  syncId: string; itemId: string; itemName: string; boardName: string; groupName: string; itemUrl: string; timeZone: string;
  column: "date" | "timeline"; value: unknown;
}

export function eventBody(i: EventInput): GoogleEventBody | null {
  const common = { summary: i.itemName, description: `${i.boardName} · ${i.groupName}\nOpen in Tuesday: ${i.itemUrl}`, status: "confirmed" as const,
    extendedProperties: { private: { tuesdayItemId: i.itemId, tuesdaySyncId: i.syncId } } };
  const v = i.value as { date?: string; time?: string; from?: string; to?: string } | null;
  if (!v) return null;
  if (i.column === "timeline") return v.from && v.to ? { ...common, start: { date: v.from }, end: { date: nextDay(v.to) } } : null;
  if (!v.date) return null;
  if (!v.time) return { ...common, start: { date: v.date }, end: { date: nextDay(v.date) } };
  const start = `${v.date}T${v.time}:00`;
  return { ...common, start: { dateTime: start, timeZone: i.timeZone }, end: { dateTime: addMinutes(start, 60), timeZone: i.timeZone } };
}

export interface MyWorkEvent {
  id: string; calendarName: string; title: string; link: string; allDay: boolean;
  day: string; bucket: "today" | "this_week" | "next_week"; time: string | null; startsAt: string; endsAt: string;
}

const parts = (iso: string, timeZone: string) => {
  const f = new Intl.DateTimeFormat("en-CA", { timeZone, year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", hourCycle: "h23" });
  const p = Object.fromEntries(f.formatToParts(new Date(iso)).map((x) => [x.type, x.value]));
  return { day: `${p.year}-${p.month}-${p.day}`, hm: `${p.hour}:${p.minute}` };
};

/**
 * Google events → My Work rows: the user's zone decides the day; past, declined and cancelled events are left out, and
 * so are the events a board sync wrote (the item already shows as its own row).
 */
export function placeEvents(sources: { calendarName: string; events: GoogleEvent[] }[], o: { now: Date; today: string; timeZone: string }): MyWorkEvent[] {
  const out: MyWorkEvent[] = [];
  for (const s of sources) for (const e of s.events) {
    if (e.cancelled || e.declined || e.fromTuesday || !e.start || !e.end) continue;
    let day: string; let time: string | null = null;
    if (e.allDay) {
      if (e.end <= o.today) continue;                       // the end date is exclusive
      day = e.start < o.today ? o.today : e.start;
    } else {
      if (Date.parse(e.end) <= o.now.getTime()) continue;
      const a = parts(e.start, o.timeZone); const b = parts(e.end, o.timeZone);
      day = a.day < o.today ? o.today : a.day;
      time = `${a.hm}–${b.hm}`;
    }
    const bucket = bucketOf(day, o.today);
    if (bucket !== "today" && bucket !== "this_week" && bucket !== "next_week") continue;
    out.push({ id: e.id, calendarName: s.calendarName, title: e.title, link: e.link, allDay: e.allDay, day, bucket, time, startsAt: e.start, endsAt: e.end });
  }
  // All-day first within a day, then by start.
  return out.sort((x, y) => x.day.localeCompare(y.day) || Number(y.allDay) - Number(x.allDay) || x.startsAt.localeCompare(y.startsAt));
}

/** Minutes of timed meetings still ahead today (from now; overlaps counted once). */
export function meetingMinutes(events: MyWorkEvent[], today: string, now: Date): number {
  const spans = events.filter((e) => e.day === today && !e.allDay)
    .map((e) => [Math.max(Date.parse(e.startsAt), now.getTime()), Date.parse(e.endsAt)] as const)
    .sort((a, b) => a[0] - b[0]);
  let total = 0; let end = -Infinity;
  for (const [s, e] of spans) { const from = Math.max(s, end); if (e > from) total += e - from; end = Math.max(end, e); }
  return Math.round(total / 60_000);
}
