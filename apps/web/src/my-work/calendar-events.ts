// A person's Google Calendar events in My Work: rows placed among the Today, This week and Next week items. Nothing
// here changes Google Calendar; an event can only be marked done, which hides it from My Work.
import type { ActionOutput } from "@tuesday/core";

export type CalendarEvents = ActionOutput<"calendar.events">;
export type MyWorkEvent = CalendarEvents["events"][number];
export type EventBucket = MyWorkEvent["bucket"];

/** The events of each date section, in core's order (by day, all-day first, then start). */
export function eventsBySection(events: MyWorkEvent[]): Partial<Record<EventBucket, MyWorkEvent[]>> {
  const out: Partial<Record<EventBucket, MyWorkEvent[]>> = {};
  for (const ev of events) (out[ev.bucket] ??= []).push(ev);
  return out;
}

/** The events without the ones just marked done (hidden at once, before calendar.setEventDone answers). */
export function withoutDone(events: MyWorkEvent[], done: ReadonlySet<string>): MyWorkEvent[] {
  return done.size === 0 ? events : events.filter((ev) => !done.has(ev.id));
}

export type SectionRow = { kind: "event"; event: MyWorkEvent } | { kind: "item"; itemId: string };

/**
 * A section's rows: the items in their order, with each event placed before the first item dated on or after its
 * day. Items without a date count as after every day, so events left over go after the dated items, before them.
 */
export function interleave(events: MyWorkEvent[] | undefined, items: { id: string; date: string | null }[]): SectionRow[] {
  let pending = events ?? [];
  const rows: SectionRow[] = [];
  const place = (upTo: string | null) => {
    const now = upTo === null ? pending : pending.filter((ev) => ev.day <= upTo);
    if (!now.length) return;
    rows.push(...now.map((event) => ({ kind: "event" as const, event })));
    pending = pending.filter((ev) => !now.includes(ev));
  };
  for (const item of items) {
    place(item.date);
    rows.push({ kind: "item", itemId: item.id });
  }
  place(null);
  return rows;
}

const WEEKDAYS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];

/**
 * An event's Date cell: its start time ("14:30", or "All day"). Outside Today the weekday comes first ("Tue 14:30",
 * "Tue · All day"), since This week and Next week span several days.
 */
export function eventWhen(event: Pick<MyWorkEvent, "bucket" | "day" | "time">): string {
  const start = event.time?.split("–")[0] ?? null;
  if (event.bucket === "today") return start ?? "All day";
  const weekday = WEEKDAYS[new Date(`${event.day}T00:00:00Z`).getUTCDay()];
  return start ? `${weekday} ${start}` : `${weekday} · All day`;
}

// The Show calendar events switch, per user and browser. A convenience only, so every access is guarded.
export const showEventsKey = (userId: string) => `tuesday:my-work:calendar:${userId}`;

export function loadShowEvents(storage: Pick<Storage, "getItem"> | null, userId: string): boolean {
  try {
    return storage?.getItem(showEventsKey(userId)) !== "0";
  } catch {
    return true;
  }
}

export function saveShowEvents(storage: Pick<Storage, "setItem"> | null, userId: string, show: boolean): void {
  try {
    storage?.setItem(showEventsKey(userId), show ? "1" : "0");
  } catch {
    // Private mode or a full quota: the switch is just on again next time.
  }
}

/**
 * Reconnecting goes through Google's consent screen, then comes back to My Work. A person who let Tuesday add events
 * asks for that again, so their board syncs keep working.
 */
export const reconnectHref = (canWrite: boolean) => `/api/calendar/connect?${canWrite ? "write=1&" : ""}return=/my-work`;

/** Plan my day's line about today's meetings, or null with none. */
export function meetingLine(minutes: number): string | null {
  if (minutes <= 0) return null;
  const h = Math.floor(minutes / 60);
  const m = minutes % 60;
  const span = h === 0 ? `${m}m` : m === 0 ? `${h}h` : `${h}h ${m}m`;
  return `You have ${span} of meetings today`;
}
