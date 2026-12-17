import { and, count, desc, eq, inArray, isNotNull, isNull, lte, or, sql } from "drizzle-orm";
import { z } from "zod";
import { user } from "../db/schema/auth.ts";
import { NOTIFICATION_KINDS, notifications } from "../db/schema/my-work.ts";
import { boards, items } from "../db/schema/work.ts";
import { SNOOZE_PRESETS, snoozeUntil } from "../my-work/snooze.ts";
import { defineAction } from "../runtime/define.ts";
import { invalid, notFound } from "../runtime/errors.ts";
import type { ActionContext } from "../runtime/types.ts";
import { effectiveTimeZone, loadPrefs } from "./prefs.ts";

export const InboxEntrySchema = z.object({
  /** itemId and itemName are null on an entry with no item (kind summary); boardId and boardName are then the summary's board. */
  id: z.string(), kind: z.enum(NOTIFICATION_KINDS), itemId: z.string().nullable(), itemName: z.string().nullable(),
  boardId: z.string().nullable(), boardName: z.string().nullable(),
  actorId: z.string().nullable(), actorName: z.string().nullable(), summary: z.string(), createdAt: z.string(),
  readAt: z.string().nullable(), snoozedUntil: z.string().nullable(), cursor: z.string(),
  /** A replies summary's board and the time it counts (ISO; from exclusive, to inclusive). Null on other entries. */
  meta: z.object({ boardId: z.string(), from: z.string(), to: z.string() }).nullable(),
});

/** The entry's board: its item's, or a summary's (meta.boardId). */
const entryBoardId = sql`coalesce(${items.boardId}, (${notifications.meta}->>'boardId')::uuid)`;

/** Mine, not cleared, not snoozed into the future, on a live item (when it has one) and a live board. */
const visible = (ctx: ActionContext, now: Date) => and(
  ctx.own(notifications), eq(notifications.userId, ctx.actor.userId), isNull(notifications.clearedAt),
  or(isNull(notifications.snoozedUntil), lte(notifications.snoozedUntil, now)),
  or(isNull(notifications.itemId), isNull(items.deletedAt)), isNull(boards.deletedAt),
);

/**
 * Paging key: (created_at, id), newest first. Entries written in one transaction share created_at, and a JS Date
 * drops Postgres microseconds, so the cursor carries the full-precision time from the database plus the id.
 */
const cursorAt = sql<string>`to_char(${notifications.createdAt} at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.US"Z"')`;
const CURSOR = /^(\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{6}Z)_([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})$/i;

function parseCursor(cursor: string) {
  const m = CURSOR.exec(cursor);
  const at = m ? new Date(m[1]!) : null;
  // Round-trip so an impossible date (Feb 30) is refused here instead of by Postgres.
  if (!m || !at || Number.isNaN(at.getTime()) || at.toISOString().slice(0, 23) !== m[1]!.slice(0, 23)) throw invalid("cursor must be the nextCursor of a previous page");
  return { at: m[1]!, id: m[2]! };
}

export const inboxList = defineAction({
  name: "inbox.list",
  description: "Your Inbox, newest first: mentions, new assignments and comments on your items, replies, automation notices and replies summaries. " +
    "A summary (kind summary) has no item: itemId and itemName are null, boardId is its board and meta its time span. filter unread shows only unread " +
    "entries. Each entry's cursor continues the list after it.",
  input: z.object({ filter: z.enum(["all", "unread"]).default("all"), cursor: z.string().optional(), limit: z.number().int().min(1).max(100).default(50) }),
  output: z.object({ entries: z.array(InboxEntrySchema), nextCursor: z.string().nullable() }),
  kind: "read",
  role: "member",
  async run(ctx, input) {
    const now = new Date();
    const before = input.cursor ? parseCursor(input.cursor) : null;
    const rows = await ctx.tx
      .select({ n: notifications, at: cursorAt, itemName: items.name, boardId: boards.id, boardName: boards.name, actorName: user.name })
      .from(notifications)
      .leftJoin(items, and(ctx.own(items), eq(items.id, notifications.itemId)))
      .innerJoin(boards, and(ctx.own(boards), sql`${boards.id} = ${entryBoardId}`))
      .leftJoin(user, eq(user.id, notifications.actorId))
      .where(and(
        visible(ctx, now), input.filter === "unread" ? isNull(notifications.readAt) : undefined,
        before ? sql`(${notifications.createdAt}, ${notifications.id}) < (${before.at}::timestamptz, ${before.id}::uuid)` : undefined,
      ))
      .orderBy(desc(notifications.createdAt), desc(notifications.id))
      .limit(input.limit + 1);
    const page = rows.slice(0, input.limit);
    const last = page[page.length - 1];
    return {
      entries: page.map((r) => ({
        id: r.n.id, kind: r.n.kind, itemId: r.n.itemId, itemName: r.n.itemId ? r.itemName : null, boardId: r.boardId, boardName: r.boardName,
        actorId: r.n.actorId, actorName: r.actorName, summary: r.n.summary, createdAt: r.n.createdAt.toISOString(),
        readAt: r.n.readAt?.toISOString() ?? null, snoozedUntil: r.n.snoozedUntil?.toISOString() ?? null,
        cursor: `${r.at}_${r.n.id}`, meta: r.n.meta ?? null,
      })),
      nextCursor: rows.length > input.limit && last ? `${last.at}_${last.n.id}` : null,
    };
  },
});

export const inboxCount = defineAction({
  name: "inbox.count",
  description: "How many unread Inbox entries you have.",
  input: z.object({}),
  output: z.object({ unread: z.number() }),
  kind: "read",
  role: "member",
  async run(ctx) {
    const [row] = await ctx.tx.select({ n: count() }).from(notifications)
      .leftJoin(items, and(ctx.own(items), eq(items.id, notifications.itemId)))
      .innerJoin(boards, and(ctx.own(boards), sql`${boards.id} = ${entryBoardId}`))
      .where(and(visible(ctx, new Date()), isNull(notifications.readAt)));
    return { unread: Number(row?.n ?? 0) };
  },
});

const mine = (ctx: ActionContext) => and(ctx.own(notifications), eq(notifications.userId, ctx.actor.userId));

export const inboxMarkRead = defineAction({
  name: "inbox.markRead",
  description: "Mark Inbox entries read: ids, or all: true for every unread entry.",
  input: z.object({ ids: z.array(z.uuid()).max(500).optional(), all: z.boolean().optional() }),
  output: z.object({ updated: z.number() }),
  kind: "write",
  role: "member",
  async run(ctx, input) {
    if (!input.all && !input.ids?.length) throw invalid("Give ids or all: true");
    const rows = await ctx.tx.update(notifications).set({ readAt: new Date() })
      .where(and(mine(ctx), isNull(notifications.readAt), input.all ? undefined : inArray(notifications.id, input.ids!)))
      .returning({ id: notifications.id });
    return { updated: rows.length };
  },
});

export const inboxClear = defineAction({
  name: "inbox.clear",
  description: "Clear Inbox entries (they stop showing): ids, or allRead: true for every read entry.",
  input: z.object({ ids: z.array(z.uuid()).max(500).optional(), allRead: z.boolean().optional() }),
  output: z.object({ updated: z.number() }),
  kind: "write",
  role: "member",
  async run(ctx, input) {
    if (!input.allRead && !input.ids?.length) throw invalid("Give ids or allRead: true");
    const now = new Date();
    const rows = await ctx.tx.update(notifications).set({ clearedAt: now, readAt: sql`coalesce(${notifications.readAt}, ${now})` })
      .where(and(mine(ctx), isNull(notifications.clearedAt), input.allRead ? isNotNull(notifications.readAt) : inArray(notifications.id, input.ids!)))
      .returning({ id: notifications.id });
    return { updated: rows.length };
  },
});

export const inboxSnooze = defineAction({
  name: "inbox.snooze",
  description: "Hide an Inbox entry until later: preset later_today, tomorrow or next_week, or an ISO time in until. until: null brings it back.",
  input: z.object({ id: z.uuid(), preset: z.enum(SNOOZE_PRESETS).optional(), until: z.iso.datetime({ offset: true }).nullable().optional() }),
  output: z.object({ id: z.string(), snoozedUntil: z.string().nullable() }),
  kind: "write",
  role: "member",
  async run(ctx, input) {
    if ((input.preset === undefined) === (input.until === undefined)) throw invalid("Give either preset or until");
    const until = input.preset ? snoozeUntil(input.preset, new Date(), effectiveTimeZone(await loadPrefs(ctx))) : input.until ? new Date(input.until) : null;
    const [row] = await ctx.tx.update(notifications).set({ snoozedUntil: until })
      .where(and(mine(ctx), eq(notifications.id, input.id))).returning({ id: notifications.id });
    if (!row) throw notFound("Inbox entry");
    return { id: row.id, snoozedUntil: until?.toISOString() ?? null };
  },
});
