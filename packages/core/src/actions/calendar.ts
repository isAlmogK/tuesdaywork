import { and, count, eq, inArray } from "drizzle-orm";
import { z } from "zod";
import { decryptSecret } from "../ai/crypto.ts";
import { freshToken, loadConnection, saveTokens, type ConnectionRow } from "../calendar/connection.ts";
import { ownerTimeZone } from "../calendar/jobs.ts";
import { WRITE_SCOPES } from "../calendar/google.ts";
import { placeEvents, type MyWorkEvent } from "../calendar/map.ts";
import { enqueueCalendar } from "../calendar/queue.ts";
import { GoogleRefused, type GoogleCalendarInfo, type GoogleRuntime } from "../calendar/types.ts";
import { user } from "../db/schema/auth.ts";
import { calendarEventLinks, calendarSyncs, googleCalendarConnections } from "../db/schema/calendar.ts";
import { boards, columns } from "../db/schema/work.ts";
import { bucketOf } from "../my-work/buckets.ts";
import { addDays, localDay, zonedTime } from "../my-work/days.ts";
import { defineAction } from "../runtime/define.ts";
import { TuesdayError, conflict, invalid, notFound } from "../runtime/errors.ts";
import type { ActionContext } from "../runtime/types.ts";
import { loadBoard } from "./boards.ts";
import { effectiveTimeZone, loadPrefs } from "./prefs.ts";

// Connecting needs Google's consent screen and disconnecting revokes access, so only a person in the web app runs these.
const CONNECT_UI_ONLY = "Connect Google Calendar in Tuesday's Settings → Calendar.";
// Picking a calendar needs the person's own Google account, so turning a sync on happens in the web app.
const ENABLE_UI_ONLY = "Turn on Google Calendar sync from the board's Calendar view.";
const DISCONNECT_UI_ONLY = "Disconnect Google Calendar in Tuesday's Settings → Calendar.";

const notSetUp = () => invalid("Google Calendar isn't set up on this server.");
const notConnected = () => new TuesdayError("not_found", "Google Calendar isn't connected. Connect it in Tuesday's Settings → Calendar.");

export const MyWorkEventSchema = z.object({
  id: z.string(), calendarName: z.string(), title: z.string(), link: z.string(), allDay: z.boolean(),
  day: z.string(), bucket: z.enum(["today", "this_week", "next_week"]), time: z.string().nullable(),
  startsAt: z.string(), endsAt: z.string(),
});

const CalendarSchema = z.object({ id: z.string(), name: z.string(), primary: z.boolean(), canWrite: z.boolean(), picked: z.boolean() });
const SyncSchema = z.object({
  id: z.string(), boardId: z.string(), boardName: z.string(), columnTitle: z.string().nullable(), calendarName: z.string(),
  status: z.enum(["active", "paused"]), lastSyncedAt: z.string().nullable(),
});
const StatusSchema = z.object({
  available: z.boolean(), connected: z.boolean(), needsReconnect: z.boolean(), email: z.string().nullable(), canWrite: z.boolean(),
  calendars: z.array(CalendarSchema), syncs: z.array(SyncSchema),
});
const EventsSchema = z.object({
  connected: z.boolean(), needsReconnect: z.boolean(), canWrite: z.boolean(), today: z.string(), timeZone: z.string(), events: z.array(MyWorkEventSchema),
});

/** The calendars that feed My Work: the picked ones, or the primary one until the person picks. */
const isPicked = (row: ConnectionRow, c: GoogleCalendarInfo) => (row.calendarIds ? row.calendarIds.includes(c.id) : c.primary);

/** From now to the end of the last day My Work calls "next week" (bucketOf's rule), in the person's zone. */
function eventWindow(now: Date, today: string, timeZone: string) {
  let last = today;
  while (bucketOf(addDays(last, 1), today) !== "later") last = addDays(last, 1);
  return { timeMin: now.toISOString(), timeMax: zonedTime(addDays(last, 1), 0, timeZone).toISOString() };
}

/** At most this many done events are kept; the oldest days go first. */
const MAX_DONE_EVENTS = 500;

/** The done list after marking (or unmarking) one event: no duplicates, nothing from before yesterday, by day. */
export function nextDoneEvents(list: { id: string; day: string }[], change: { id: string; day: string; done: boolean }, today: string) {
  const oldest = addDays(today, -1);
  const kept = list.filter((e) => e.id !== change.id && e.day >= oldest);
  const next = change.done ? [...kept, { id: change.id, day: change.day }] : kept;
  return next.sort((a, b) => a.day.localeCompare(b.day)).slice(-MAX_DONE_EVENTS);
}

export interface MyEvents { connected: boolean; needsReconnect: boolean; canWrite: boolean; today: string; timeZone: string; events: MyWorkEvent[] }

/**
 * The caller's Google events for My Work, placed in their zone. Never throws GoogleRefused (that is needsReconnect);
 * other Google errors are thrown. myWork.planDay reuses this.
 */
export async function loadMyEvents(ctx: ActionContext, now: Date): Promise<MyEvents> {
  const timeZone = effectiveTimeZone(await loadPrefs(ctx));
  const today = localDay(now, timeZone);
  const empty: MyEvents = { connected: false, needsReconnect: false, canWrite: false, today, timeZone, events: [] };
  const g = ctx.google;
  if (!g) return empty;
  const row = await loadConnection(ctx.tx, ctx.actor.userId);
  if (!row) return empty;
  const canWrite = row.scopes.includes(WRITE_SCOPES[0]!);
  try {
    const token = await freshToken(ctx.tx, g, ctx.actor.userId);
    const picked = (await g.api.listCalendars(token)).filter((c) => isPicked(row, c));
    const { timeMin, timeMax } = eventWindow(now, today, timeZone);
    const sources = await Promise.all(picked.map(async (c) => ({ calendarName: c.name, events: await g.api.listEvents(token, c.id, timeMin, timeMax) })));
    const done = new Set(row.doneEvents.map((e) => e.id));
    const events = placeEvents(sources, { now, today, timeZone }).filter((e) => !done.has(e.id));
    return { connected: true, needsReconnect: false, canWrite, today, timeZone, events };
  } catch (err) {
    if (err instanceof GoogleRefused) return { ...empty, connected: true, needsReconnect: true, canWrite };
    throw err;
  }
}

async function loadSyncs(ctx: ActionContext) {
  const rows = await ctx.tx
    .select({
      id: calendarSyncs.id, boardId: calendarSyncs.boardId, boardName: boards.name, columnTitle: columns.title,
      calendarName: calendarSyncs.calendarName, status: calendarSyncs.status, lastSyncedAt: calendarSyncs.lastSyncedAt,
    })
    .from(calendarSyncs)
    .innerJoin(boards, and(ctx.own(boards), eq(boards.id, calendarSyncs.boardId)))
    .leftJoin(columns, and(ctx.own(columns), eq(columns.id, calendarSyncs.columnId)))
    .where(and(ctx.own(calendarSyncs), eq(calendarSyncs.ownerUserId, ctx.actor.userId)))
    .orderBy(calendarSyncs.createdAt);
  return rows.map((r) => ({ ...r, columnTitle: r.columnTitle ?? null, lastSyncedAt: r.lastSyncedAt?.toISOString() ?? null }));
}

/** A token and the calendar list, for actions that need a working connection. GoogleRefused becomes a fix-it error. */
async function calendarsFor(ctx: ActionContext, g: GoogleRuntime) {
  try {
    return await g.api.listCalendars(await freshToken(ctx.tx, g, ctx.actor.userId));
  } catch (err) {
    if (err instanceof GoogleRefused) throw invalid("Google refused the calendar connection. Reconnect Google Calendar in Tuesday's Settings → Calendar.");
    throw err;
  }
}

export const calendarConnect = defineAction({
  name: "calendar.connect",
  description: "Connects your Google Calendar with the code from Google's consent screen (PKCE), and resumes your paused calendar syncs.",
  input: z.object({ code: z.string().min(1), codeVerifier: z.string().min(1), redirectUri: z.string().min(1) }),
  output: z.object({ connected: z.literal(true), email: z.string().nullable() }),
  kind: "write",
  role: "member",
  uiOnly: CONNECT_UI_ONLY,
  async run(ctx, input) {
    const g = ctx.google;
    if (!g) throw notSetUp();
    let tokens;
    try {
      tokens = await g.api.exchangeCode(input);
    } catch (err) {
      if (err instanceof GoogleRefused) throw invalid("Google refused the sign-in. Try connecting again.");
      throw err;
    }
    await saveTokens(ctx.tx, g, ctx.actor.userId, tokens);
    const resumed = await ctx.tx.update(calendarSyncs).set({ status: "active", lastError: null })
      .where(and(ctx.own(calendarSyncs), eq(calendarSyncs.ownerUserId, ctx.actor.userId), eq(calendarSyncs.status, "paused")))
      .returning({ id: calendarSyncs.id });
    // Changes made while a sync was paused were never written: write the whole column again.
    for (const s of resumed) await enqueueCalendar(ctx.tx, ctx.accountId, { calendar: "backfill", syncId: s.id });
    return { connected: true as const, email: tokens.email };
  },
});

export const calendarStatus = defineAction({
  name: "calendar.status",
  description: "Your Google Calendar connection: whether the server supports it, whether you're connected (and need to reconnect), your calendars with the ones feeding My Work marked picked, and your board syncs in this team.",
  input: z.object({}),
  output: StatusSchema,
  kind: "read",
  role: "member",
  async run(ctx) {
    const base = {
      available: !!ctx.google, connected: false, needsReconnect: false, email: null as string | null, canWrite: false,
      calendars: [] as z.input<typeof CalendarSchema>[], syncs: await loadSyncs(ctx),
    };
    const row = await loadConnection(ctx.tx, ctx.actor.userId);
    if (!row) return base;
    const mine = { ...base, connected: true, email: row.googleEmail, canWrite: row.scopes.includes(WRITE_SCOPES[0]!) };
    const g = ctx.google;
    if (!g) return mine;
    try {
      const calendars = await g.api.listCalendars(await freshToken(ctx.tx, g, ctx.actor.userId));
      return { ...mine, calendars: calendars.map((c) => ({ ...c, picked: isPicked(row, c) })) };
    } catch (err) {
      if (err instanceof GoogleRefused) return { ...mine, needsReconnect: true };
      throw err;
    }
  },
});

export const calendarSetCalendars = defineAction({
  name: "calendar.setCalendars",
  description: "Choose which of your Google calendars show in My Work (ids from calendar.status). An empty list shows none.",
  input: z.object({ calendarIds: z.array(z.string().min(1)).max(50) }),
  output: z.object({ calendarIds: z.array(z.string()) }),
  kind: "write",
  role: "member",
  async run(ctx, input) {
    const g = ctx.google;
    if (!g) throw notSetUp();
    if (!(await loadConnection(ctx.tx, ctx.actor.userId))) throw invalid("Connect Google Calendar first, in Tuesday's Settings → Calendar.");
    const known = new Set((await calendarsFor(ctx, g)).map((c) => c.id));
    const unknown = input.calendarIds.find((id) => !known.has(id));
    if (unknown !== undefined) throw invalid(`Unknown calendar ${unknown}. Use an id from calendar.status`);
    const calendarIds = [...new Set(input.calendarIds)];
    await ctx.tx.update(googleCalendarConnections).set({ calendarIds, updatedAt: new Date() })
      .where(eq(googleCalendarConnections.userId, ctx.actor.userId));
    return { calendarIds };
  },
});

export const calendarEvents = defineAction({
  name: "calendar.events",
  description: "Your Google Calendar events from now to the end of next week, in your time zone, from the calendars picked for My Work (events Tuesday's board syncs wrote are left out). needsReconnect means Google refused the connection; canWrite means you allowed Tuesday to add events.",
  input: z.object({}),
  output: EventsSchema,
  kind: "read",
  role: "member",
  run: (ctx) => loadMyEvents(ctx, new Date()),
});

export const calendarSetEventDone = defineAction({
  name: "calendar.setEventDone",
  description: "Mark one of your Google Calendar events done in My Work (done: true), or put it back (done: false). eventId and day (YYYY-MM-DD) come from calendar.events. A done event is left out of calendar.events and of Plan my day; nothing changes in Google Calendar.",
  input: z.object({ eventId: z.string().min(1).max(1024), day: z.iso.date(), done: z.boolean() }),
  output: z.object({ done: z.boolean() }),
  kind: "write",
  role: "member",
  async run(ctx, input) {
    // Locked, so two events marked done at once both land (each write replaces the whole list).
    const [row] = await ctx.tx.select({ doneEvents: googleCalendarConnections.doneEvents }).from(googleCalendarConnections)
      .where(eq(googleCalendarConnections.userId, ctx.actor.userId)).for("update");
    if (!row) throw notConnected();
    const today = localDay(new Date(), effectiveTimeZone(await loadPrefs(ctx)));
    const doneEvents = nextDoneEvents(row.doneEvents, { id: input.eventId, day: input.day, done: input.done }, today);
    await ctx.tx.update(googleCalendarConnections).set({ doneEvents, updatedAt: new Date() })
      .where(eq(googleCalendarConnections.userId, ctx.actor.userId));
    return { done: input.done };
  },
});

export const calendarDisconnect = defineAction({
  name: "calendar.disconnect",
  description: "Disconnects your Google Calendar: revokes Tuesday's access at Google, forgets the tokens and pauses your board syncs in this team. Ask the user to confirm first.",
  input: z.object({}),
  output: z.object({ disconnected: z.literal(true) }),
  kind: "destructive",
  role: "member",
  uiOnly: DISCONNECT_UI_ONLY,
  async run(ctx) {
    const row = await loadConnection(ctx.tx, ctx.actor.userId);
    if (!row) throw notConnected();
    const g = ctx.google;
    if (g) {
      // Revoking the refresh token also ends its access tokens.
      let token: string | null = null;
      try {
        token = decryptSecret(row.refreshTokenEnc ?? row.accessTokenEnc, g.secret);
      } catch {
        // A token we can't read (the server key changed) can't be revoked; forgetting it is all that's left.
      }
      if (token) await g.api.revoke(token);
    }
    await ctx.tx.delete(googleCalendarConnections).where(eq(googleCalendarConnections.userId, ctx.actor.userId));
    await ctx.tx.update(calendarSyncs).set({ status: "paused", lastError: "Disconnected" })
      .where(and(ctx.own(calendarSyncs), eq(calendarSyncs.ownerUserId, ctx.actor.userId)));
    return { disconnected: true as const };
  },
});

const BoardSyncSchema = z.object({
  id: z.string(), columnId: z.string(), columnTitle: z.string().nullable(), calendarName: z.string(), ownerUserId: z.string(),
  ownerName: z.string(), status: z.enum(["active", "paused"]), lastSyncedAt: z.string().nullable(), lastError: z.string().nullable(),
  eventCount: z.number().int(),
});

/** Every sync on a board (anyone's), with how many items have an event in its calendar. */
async function boardSyncs(ctx: ActionContext, boardId: string) {
  const rows = await ctx.tx
    .select({
      id: calendarSyncs.id, columnId: calendarSyncs.columnId, columnTitle: columns.title, calendarName: calendarSyncs.calendarName,
      ownerUserId: calendarSyncs.ownerUserId, ownerName: user.name, status: calendarSyncs.status, lastSyncedAt: calendarSyncs.lastSyncedAt,
      lastError: calendarSyncs.lastError,
    })
    .from(calendarSyncs)
    .innerJoin(user, eq(user.id, calendarSyncs.ownerUserId))
    .leftJoin(columns, and(ctx.own(columns), eq(columns.id, calendarSyncs.columnId)))
    .where(and(ctx.own(calendarSyncs), eq(calendarSyncs.boardId, boardId)))
    .orderBy(calendarSyncs.createdAt);
  const counts = rows.length
    ? await ctx.tx.select({ syncId: calendarEventLinks.syncId, n: count() }).from(calendarEventLinks)
      .where(and(ctx.own(calendarEventLinks), inArray(calendarEventLinks.syncId, rows.map((r) => r.id))))
      .groupBy(calendarEventLinks.syncId)
    : [];
  const byId = new Map(counts.map((c) => [c.syncId, c.n]));
  return rows.map((r) => ({
    ...r, columnTitle: r.columnTitle ?? null, lastSyncedAt: r.lastSyncedAt?.toISOString() ?? null, eventCount: byId.get(r.id) ?? 0,
  }));
}

export const calendarSyncGet = defineAction({
  name: "calendarSync.get",
  description: "A board's Google Calendar syncs: which Date or Timeline column goes to whose calendar, its status (paused with lastError when Google refused or the owner left), when it last synced and how many items have an event.",
  input: z.object({ boardId: z.uuid() }),
  output: z.object({ syncs: z.array(BoardSyncSchema) }),
  kind: "read",
  role: "member",
  async run(ctx, input) {
    await loadBoard(ctx, input.boardId);
    return { syncs: await boardSyncs(ctx, input.boardId) };
  },
});

export const calendarSyncEnable = defineAction({
  name: "calendarSync.enable",
  description: "Turns on one-way sync of a board's Date or Timeline column to one of your Google calendars (calendarId from calendar.status, or newCalendar to create one named after the board). Writes the column's dated items, then keeps them in step.",
  input: z.object({ boardId: z.uuid(), columnId: z.uuid(), calendarId: z.string().min(1).optional(), newCalendar: z.literal(true).optional() }),
  output: BoardSyncSchema,
  kind: "write",
  role: "member",
  uiOnly: ENABLE_UI_ONLY,
  async run(ctx, input) {
    const board = await loadBoard(ctx, input.boardId);
    const [column] = await ctx.tx.select({ id: columns.id, type: columns.type, scope: columns.scope }).from(columns)
      .where(and(ctx.own(columns), eq(columns.id, input.columnId), eq(columns.boardId, board.id)));
    if (!column || column.scope !== "item" || (column.type !== "date" && column.type !== "timeline")) {
      throw invalid("Pick a Date or Timeline column of this board's items.");
    }
    if (!input.newCalendar && !input.calendarId) throw invalid("Pick a calendar (calendarId from calendar.status) or create one (newCalendar).");
    const g = ctx.google;
    if (!g) throw notSetUp();
    const row = await loadConnection(ctx.tx, ctx.actor.userId);
    if (!row) throw invalid("Connect Google Calendar first, in Tuesday's Settings → Calendar.");
    if (!row.scopes.includes(WRITE_SCOPES[0]!)) throw invalid("Allow Tuesday to add events first");
    const [taken] = await ctx.tx.select({ id: calendarSyncs.id }).from(calendarSyncs)
      .where(and(ctx.own(calendarSyncs), eq(calendarSyncs.boardId, board.id), eq(calendarSyncs.columnId, column.id)));
    const alreadySynced = () => conflict("This column already syncs to Google Calendar.");
    if (taken) throw alreadySynced();
    let calendar: { id: string; name: string };
    try {
      const token = await freshToken(ctx.tx, g, ctx.actor.userId);
      if (input.newCalendar) {
        const zone = await ownerTimeZone(ctx.tx, ctx.accountId, ctx.actor.userId);
        calendar = { id: await g.api.createCalendar(token, board.name, zone), name: board.name };
      } else {
        const found = (await g.api.listCalendars(token)).find((c) => c.id === input.calendarId && c.canWrite);
        if (!found) throw invalid("Pick a calendar you can add events to, from calendar.status.");
        calendar = found;
      }
    } catch (err) {
      if (err instanceof GoogleRefused) throw invalid("Google refused the calendar connection. Reconnect Google Calendar in Tuesday's Settings → Calendar.");
      throw err;
    }
    const [sync] = await ctx.tx.insert(calendarSyncs).values({
      accountId: ctx.accountId, boardId: board.id, columnId: column.id, ownerUserId: ctx.actor.userId,
      googleCalendarId: calendar.id, calendarName: calendar.name,
    }).onConflictDoNothing().returning({ id: calendarSyncs.id });
    if (!sync) throw alreadySynced();
    await enqueueCalendar(ctx.tx, ctx.accountId, { calendar: "backfill", syncId: sync.id });
    return (await boardSyncs(ctx, board.id)).find((s) => s.id === sync.id)!;
  },
});

export const calendarSyncDisable = defineAction({
  name: "calendarSync.disable",
  description: "Turns off a board's Google Calendar sync (syncId from calendarSync.get). removeEvents true also deletes the events it wrote from the calendar; false leaves them there. Ask the user to confirm first.",
  input: z.object({ syncId: z.uuid(), removeEvents: z.boolean() }),
  output: z.object({ disabled: z.literal(true), removingEvents: z.number().int() }),
  kind: "destructive",
  role: "member",
  async run(ctx, input) {
    const [sync] = await ctx.tx.select().from(calendarSyncs).where(and(ctx.own(calendarSyncs), eq(calendarSyncs.id, input.syncId)));
    if (!sync) throw notFound("Calendar sync");
    let removingEvents = 0;
    if (input.removeEvents) {
      // Queued before the sync is deleted (its links cascade), each job carries what it needs.
      const links = await ctx.tx.select({ itemId: calendarEventLinks.itemId }).from(calendarEventLinks)
        .where(and(ctx.own(calendarEventLinks), eq(calendarEventLinks.syncId, sync.id)));
      for (const l of links) {
        removingEvents += await enqueueCalendar(ctx.tx, ctx.accountId, {
          calendar: "remove", syncId: sync.id, itemId: l.itemId, calendarId: sync.googleCalendarId, ownerUserId: sync.ownerUserId,
        });
      }
    }
    await ctx.tx.delete(calendarSyncs).where(and(ctx.own(calendarSyncs), eq(calendarSyncs.id, sync.id)));
    return { disabled: true as const, removingEvents };
  },
});
