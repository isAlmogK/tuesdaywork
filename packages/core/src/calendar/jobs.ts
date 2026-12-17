import { and, asc, eq, gt, isNull, sql } from "drizzle-orm";
import type { Tx } from "../db/client.ts";
import { member } from "../db/schema/auth.ts";
import type { CalendarJobPayload } from "../db/schema/automations.ts";
import { calendarEventLinks, calendarSyncs } from "../db/schema/calendar.ts";
import { accountSettings, userPrefs } from "../db/schema/my-work.ts";
import { boards, columns, groups, items } from "../db/schema/work.ts";
import { safeTimeZone } from "../my-work/days.ts";
import { invalid } from "../runtime/errors.ts";
import type { RunDeps } from "../runtime/run.ts";
import { withAccount } from "../runtime/tenant.ts";
import { freshToken } from "./connection.ts";
import { eventBody, eventIdFor } from "./map.ts";
import { enqueueCalendar } from "./queue.ts";
import { GoogleCalendarGone, GoogleRefused, GoogleRejected, type GoogleRuntime } from "./types.ts";

export interface CalendarJob { id: string; accountId: string; payload: CalendarJobPayload }
type SyncRow = typeof calendarSyncs.$inferSelect;

export const OWNER_LEFT = "The owner left the team";
const REFUSED = "Google refused the connection";
const CALENDAR_GONE = "The Google calendar is gone or no longer writable";
const rejectedEvent = (itemId: string) => `Google rejected an event (${itemId})`;
/** Why to pause a sync after this error, or null to let the runner retry or fail the job. */
function pauseReason(err: unknown): string | null {
  if (err instanceof GoogleCalendarGone) return CALENDAR_GONE;
  // "You need to have writer access to this calendar": the token is fine, the calendar isn't shared any more.
  if (err instanceof GoogleRefused) return err.reason === "requiredAccessLevel" ? CALENDAR_GONE : REFUSED;
  return null;
}
/** Items one backfill job writes; a full page queues the next one. */
const BACKFILL_PAGE = 100;

/** The owner's zone in this team: their own, then the team's, then UTC. */
export async function ownerTimeZone(tx: Tx, accountId: string, userId: string): Promise<string> {
  const [prefs] = await tx.select({ timeZone: userPrefs.timeZone }).from(userPrefs)
    .where(and(eq(userPrefs.accountId, accountId), eq(userPrefs.userId, userId)));
  if (prefs?.timeZone) return safeTimeZone(prefs.timeZone);
  const [team] = await tx.select({ timeZone: accountSettings.timeZone }).from(accountSettings).where(eq(accountSettings.accountId, accountId));
  return safeTimeZone(team?.timeZone);
}

/**
 * Runs one calendar job. Returns when the job is done (including a missing or paused sync, or Google refusing, which
 * pauses the sync); throws to have the runner retry (plain Error) or fail (TuesdayError) it.
 */
export async function runCalendarJob(deps: RunDeps, job: CalendarJob, now: Date): Promise<void> {
  const g = deps.google;
  if (!g) throw invalid("Google Calendar isn't set up on this server.");
  const p = job.payload;
  if (p.calendar === "remove") {
    if (!p.calendarId || !p.ownerUserId || !p.itemId) return;
    const { calendarId, ownerUserId, itemId } = p;
    try {
      await withAccount(deps.db, job.accountId, async (tx) => {
        await g.api.deleteEvent(await freshToken(tx, g, ownerUserId), calendarId, eventIdFor(p.syncId, itemId));
        await tx.delete(calendarEventLinks).where(and(eq(calendarEventLinks.accountId, job.accountId),
          eq(calendarEventLinks.syncId, p.syncId), eq(calendarEventLinks.itemId, itemId)));
      }, { userId: ownerUserId });
    } catch (err) {
      // The sync is gone, so there is nothing to pause: the event stays in the owner's calendar.
      if (err instanceof GoogleRefused || err instanceof GoogleCalendarGone || err instanceof GoogleRejected) return;
      throw err;
    }
    return;
  }

  const sync = await withAccount(deps.db, job.accountId, async (tx) => {
    const [row] = await tx.select().from(calendarSyncs).where(and(eq(calendarSyncs.accountId, job.accountId), eq(calendarSyncs.id, p.syncId)));
    if (!row || row.status !== "active") return null;
    const [owner] = await tx.select({ id: member.id }).from(member)
      .where(and(eq(member.organizationId, job.accountId), eq(member.userId, row.ownerUserId)));
    if (!owner) {
      await pause(tx, job.accountId, row.id, OWNER_LEFT);
      return null;
    }
    return row;
  });
  if (!sync) return;

  try {
    await withAccount(deps.db, job.accountId, async (tx) => {
      const writer = await itemWriter(tx, deps, g, job.accountId, sync);
      // An event Google rejects (400) is skipped and noted; retrying can't fix it, and the rest still gets written.
      // Only the Google call failed, so the transaction and the other items' links are intact.
      let rejected: string | null = null;
      const write = async (itemId: string) => {
        try {
          await writer.write(itemId);
        } catch (err) {
          if (!(err instanceof GoogleRejected)) throw err;
          rejected = rejectedEvent(itemId);
        }
      };
      if (p.calendar === "write") {
        if (p.itemId) await write(p.itemId);
      } else {
        const page = await tx.select({ id: items.id }).from(items)
          .where(and(eq(items.accountId, job.accountId), eq(items.boardId, sync.boardId), isNull(items.deletedAt), isNull(items.parentId),
            ...(p.cursor ? [gt(items.id, p.cursor)] : []), sql`${items.values} ->> ${sync.columnId} is not null`))
          .orderBy(asc(items.id)).limit(BACKFILL_PAGE);
        for (const row of page) await write(row.id);
        if (page.length === BACKFILL_PAGE) {
          await enqueueCalendar(tx, job.accountId, { calendar: "backfill", syncId: sync.id, cursor: page[page.length - 1]!.id });
        }
      }
      await tx.update(calendarSyncs).set({ lastSyncedAt: now, lastError: rejected })
        .where(and(eq(calendarSyncs.accountId, job.accountId), eq(calendarSyncs.id, sync.id)));
    }, { userId: sync.ownerUserId });
  } catch (err) {
    const reason = pauseReason(err);
    if (!reason) throw err;
    await withAccount(deps.db, job.accountId, (tx) => pause(tx, job.accountId, sync.id, reason));
  }
}

const pause = (tx: Tx, accountId: string, syncId: string, lastError: string) =>
  tx.update(calendarSyncs).set({ status: "paused", lastError }).where(and(eq(calendarSyncs.accountId, accountId), eq(calendarSyncs.id, syncId)));

/** Writes items of one sync with one token: puts the event, or removes it when the item no longer belongs on the calendar. */
async function itemWriter(tx: Tx, deps: RunDeps, g: GoogleRuntime, accountId: string, sync: SyncRow) {
  // The token is fetched lazily, so a job with nothing to change makes no Google call.
  let token: string | null = null;
  const tokenNow = async () => (token ??= await freshToken(tx, g, sync.ownerUserId));
  // A deleted board's items count as gone: their events are removed (undoing the delete writes them again).
  const [board] = await tx.select({ name: boards.name }).from(boards)
    .where(and(eq(boards.accountId, accountId), eq(boards.id, sync.boardId), isNull(boards.deletedAt)));
  const [column] = await tx.select({ type: columns.type }).from(columns)
    .where(and(eq(columns.accountId, accountId), eq(columns.id, sync.columnId), eq(columns.boardId, sync.boardId)));
  const kind = column?.type === "date" || column?.type === "timeline" ? column.type : null;
  const timeZone = await ownerTimeZone(tx, accountId, sync.ownerUserId);
  const groupNames = new Map<string, string>();

  return {
    async write(itemId: string) {
      const eventId = eventIdFor(sync.id, itemId);
      const [item] = await tx.select().from(items).where(and(eq(items.accountId, accountId), eq(items.id, itemId)));
      let body = null;
      if (item && board && kind && !item.deletedAt && item.boardId === sync.boardId && !item.parentId) {
        if (!groupNames.has(item.groupId)) {
          const [group] = await tx.select({ name: groups.name }).from(groups).where(and(eq(groups.accountId, accountId), eq(groups.id, item.groupId)));
          groupNames.set(item.groupId, group?.name ?? "");
        }
        body = eventBody({
          syncId: sync.id, itemId, itemName: item.name, boardName: board.name, groupName: groupNames.get(item.groupId)!,
          itemUrl: `${deps.appUrl ?? ""}/boards/${sync.boardId}?item=${itemId}`, timeZone, column: kind, value: item.values[sync.columnId] ?? null,
        });
      }
      const linkOf = and(eq(calendarEventLinks.accountId, accountId), eq(calendarEventLinks.syncId, sync.id), eq(calendarEventLinks.itemId, itemId));
      if (!body) {
        // Only items that have an event: an undated item's change makes no Google call.
        const [link] = await tx.select({ itemId: calendarEventLinks.itemId }).from(calendarEventLinks).where(linkOf);
        if (!link) return;
        await g.api.deleteEvent(await tokenNow(), sync.googleCalendarId, eventId);
        await tx.delete(calendarEventLinks).where(linkOf);
        return;
      }
      await g.api.putEvent(await tokenNow(), sync.googleCalendarId, eventId, body);
      await tx.insert(calendarEventLinks).values({ accountId, syncId: sync.id, itemId, googleEventId: eventId }).onConflictDoNothing();
    },
  };
}
