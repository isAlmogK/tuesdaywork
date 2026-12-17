import type { ActionInput, ActionOutput } from "@tuesday/core";
import { timeAgo } from "@/lib/time";

export type BoardSync = ActionOutput<"calendarSync.get">["syncs"][number];
export type CalendarStatus = ActionOutput<"calendar.status">;
export interface SyncColumn { id: string; title: string; type: string }

/** The Calendar select's value for "New calendar named after the board" (Radix Select can't hold an empty value). */
export const NEW_CALENDAR = "new";

/** Where Google sends the person back: this board's Calendar on the same column. */
export function boardReturn(boardId: string, columnId: string | null): string {
  return `/boards/${boardId}?view=calendar${columnId ? `&cal=${columnId}` : ""}`;
}

/** Connect (or reconnect) Google Calendar with write access, then come back to this board's Calendar. */
export function connectHref(boardId: string, columnId: string | null): string {
  return `/api/calendar/connect?write=1&return=${encodeURIComponent(boardReturn(boardId, columnId))}`;
}

/** A sync's one-line status, as the header and the dialog show it. */
export function syncLabel(sync: BoardSync, now: number = Date.now()): string {
  if (sync.status === "paused") return "Paused: reconnect Google Calendar";
  const base = `Syncing to ${sync.ownerName}'s '${sync.calendarName}' calendar`;
  return sync.lastSyncedAt ? `${base} · ${timeAgo(sync.lastSyncedAt, now)}` : base;
}

export type SyncControl =
  | { kind: "off"; label: string }
  | { kind: "syncing"; label: string; sync: BoardSync }
  /** `href` reconnects, for the sync's owner only; anyone else opens the dialog. */
  | { kind: "paused"; label: string; sync: BoardSync; href: string | null };

/**
 * The header control. Only the column the view shows counts: another column's sync leaves it at "Sync to Google
 * Calendar" (the dialog lists every sync).
 */
export function syncControl(
  { syncs, currentColumnId, me, boardId }: { syncs: BoardSync[]; currentColumnId: string | null; me: string; boardId: string },
  now: number = Date.now(),
): SyncControl {
  const sync = currentColumnId ? syncs.find((s) => s.columnId === currentColumnId) : undefined;
  if (!sync) return { kind: "off", label: "Sync to Google Calendar" };
  if (sync.status === "paused") {
    return { kind: "paused", label: syncLabel(sync, now), sync, href: sync.ownerUserId === me ? connectHref(boardId, currentColumnId) : null };
  }
  return { kind: "syncing", label: syncLabel(sync, now), sync };
}

/** Turning a sync on needs a connection Google still accepts, with write access. */
export const canTurnOn = (status: CalendarStatus) => status.connected && status.canWrite && !status.needsReconnect;

/** The columns a sync can still start on (a column syncs once), in the order given. */
export const openColumns = (columns: SyncColumn[], syncs: BoardSync[]) =>
  columns.filter((c) => !syncs.some((s) => s.columnId === c.id));

/** The Column select's starting value: the column the view shows while it's free, else the first free one. */
export function defaultColumn(columns: SyncColumn[], syncs: BoardSync[], currentColumnId: string | null): string | null {
  const open = openColumns(columns, syncs);
  return open.find((c) => c.id === currentColumnId)?.id ?? open[0]?.id ?? null;
}

/** The Calendar select's starting value: the primary calendar if Tuesday can write to it, else the first writable one,
 *  else a new calendar. */
export function defaultCalendar(status: CalendarStatus): string {
  const writable = status.calendars.filter((c) => c.canWrite);
  return (writable.find((c) => c.primary) ?? writable[0])?.id ?? NEW_CALENDAR;
}

export function enableInput(boardId: string, columnId: string, calendar: string): ActionInput<"calendarSync.enable"> {
  return calendar === NEW_CALENDAR ? { boardId, columnId, newCalendar: true } : { boardId, columnId, calendarId: calendar };
}

export const removeTitle = (count: number) =>
  `Remove the ${count} ${count === 1 ? "event" : "events"} from Google Calendar?`;
