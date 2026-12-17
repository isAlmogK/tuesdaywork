import { randomUUID } from "node:crypto";
import { and, eq, inArray } from "drizzle-orm";
import type { Tx } from "../db/client.ts";
import { jobs, type CalendarJobPayload } from "../db/schema/automations.ts";
import { calendarSyncs } from "../db/schema/calendar.ts";
import { items } from "../db/schema/work.ts";
import type { TuesdayEvent } from "../runtime/types.ts";

export const CALENDAR_EVENTS = ["item.created", "item.updated", "item.deleted", "item.moved_to_board", "activity.undone"];
/** activity.undo of these brings an item's name, values or the item itself back. */
const UNDONE_ITEM_ACTIONS = new Set(["items.update", "items.delete"]);

export async function enqueueCalendar(tx: Tx, accountId: string, payload: CalendarJobPayload): Promise<number> {
  const rows = await tx.insert(jobs).values({ accountId, kind: "calendar", payload, idempotencyKey: `calendar:${randomUUID()}` })
    .returning({ id: jobs.id });
  return rows.length;
}

interface ItemEvent { type: string; itemId: string; boardId: unknown; fromBoardId?: unknown; parentId?: unknown; payload: Record<string, unknown>; any: boolean }

/** The item events in this transaction; an undone item change counts as a change to every column (it carries no board). */
async function itemEvents(tx: Tx, accountId: string, events: TuesdayEvent[]): Promise<ItemEvent[]> {
  const out: ItemEvent[] = [];
  const undone = events.filter((e) => e.type === "activity.undone" && UNDONE_ITEM_ACTIONS.has(String(e.payload.action)));
  const undoneIds = [...new Set(undone.map((e) => String(e.payload.targetId)))];
  const restored = undoneIds.length
    ? await tx.select({ id: items.id, boardId: items.boardId, parentId: items.parentId }).from(items)
      .where(and(eq(items.accountId, accountId), inArray(items.id, undoneIds)))
    : [];
  for (const r of restored) out.push({ type: "item.updated", itemId: r.id, boardId: r.boardId, parentId: r.parentId, payload: {}, any: true });
  for (const e of events) {
    if (e.type === "activity.undone" || !CALENDAR_EVENTS.includes(e.type)) continue;
    const p = e.payload;
    out.push({ type: e.type, itemId: String(p.itemId), boardId: p.boardId, fromBoardId: p.fromBoardId, parentId: p.parentId, payload: p, any: false });
  }
  return out.filter((e) => !e.parentId);
}

/** Calendar jobs for this transaction's item events. Jobs read the item when they run, so one per (sync, item) is enough. */
export async function queueCalendar(tx: Tx, accountId: string, events: TuesdayEvent[]): Promise<number> {
  const relevant = await itemEvents(tx, accountId, events);
  if (!relevant.length) return 0;
  const boardIds = [...new Set(relevant.flatMap((e) => [e.boardId, e.fromBoardId]).filter((b): b is string => typeof b === "string"))];
  if (!boardIds.length) return 0;
  const syncs = await tx.select().from(calendarSyncs)
    .where(and(eq(calendarSyncs.accountId, accountId), eq(calendarSyncs.status, "active"), inArray(calendarSyncs.boardId, boardIds)));
  if (!syncs.length) return 0;
  const wanted = new Map<string, CalendarJobPayload>();
  for (const e of relevant) {
    for (const s of syncs) {
      const onBoard = s.boardId === e.boardId;
      const leftBoard = e.type === "item.moved_to_board" && s.boardId === e.fromBoardId;
      if (!onBoard && !leftBoard) continue;
      if (e.type === "item.updated" && !e.any) {
        const changes = e.payload.changes as Record<string, unknown> | undefined;
        const changed = e.payload.changed as string[] | undefined;
        if (!e.payload.nameChanged && !changes?.[s.columnId] && !changed?.includes(s.columnId)) continue;
      }
      // A write job removes the event when the item is gone, moved away or has no date, so "write" covers every case.
      wanted.set(`${s.id}:${e.itemId}`, { calendar: "write", syncId: s.id, itemId: e.itemId });
    }
  }
  let n = 0;
  for (const p of wanted.values()) n += await enqueueCalendar(tx, accountId, p);
  return n;
}
