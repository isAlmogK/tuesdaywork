import { randomUUID } from "node:crypto";
import { and, eq, inArray } from "drizzle-orm";
import type { Tx } from "../db/client.ts";
import { jobs, type MailboxJobPayload } from "../db/schema/automations.ts";
import { mailboxBoards, mailboxes } from "../db/schema/mail.ts";
import { columns, items } from "../db/schema/work.ts";
import type { TuesdayEvent } from "../runtime/types.ts";
import { normalizeAddress } from "./match.ts";

/** mailbox.queued: an action inserted mailbox jobs itself and reports how many, so the caller's kick runs them. */
export const MAILBOX_EVENTS = ["item.created", "item.updated", "mailbox.queued"];
/** A history pull takes up to this many addresses a job. */
export const BACKFILL_ADDRESSES_PER_JOB = 20;

async function enqueue(tx: Tx, accountId: string, kind: "mailbox_backfill" | "mailbox_send", payload: MailboxJobPayload): Promise<number> {
  const rows = await tx.insert(jobs).values({ accountId, kind, payload, idempotencyKey: `${kind}:${randomUUID()}` }).returning({ id: jobs.id });
  return rows.length;
}

/** History pulls for these addresses, 20 an address list. Returns how many jobs it queued. */
export async function enqueueBackfill(tx: Tx, accountId: string, mailboxId: string, addresses: string[]): Promise<number> {
  const unique = [...new Set(addresses.map(normalizeAddress).filter(Boolean))];
  let n = 0;
  for (let i = 0; i < unique.length; i += BACKFILL_ADDRESSES_PER_JOB) {
    n += await enqueue(tx, accountId, "mailbox_backfill", { mailbox: "backfill", mailboxId, addresses: unique.slice(i, i + BACKFILL_ADDRESSES_PER_JOB) });
  }
  return n;
}

export const enqueueSend = (tx: Tx, accountId: string, messageId: string) => enqueue(tx, accountId, "mailbox_send", { mailbox: "send", messageId });

/**
 * Runs in the transaction of every action, the way queueCalendar does: a new item with an Email value, or a changed
 * Email value, on a board a mailbox works with queues a history pull for that address (subitems too).
 */
export async function queueMailbox(tx: Tx, accountId: string, events: TuesdayEvent[]): Promise<number> {
  let n = events.filter((e) => e.type === "mailbox.queued").reduce((sum, e) => sum + Number(e.payload.jobs ?? 0), 0);
  const changes = events.filter((e) => e.type === "item.created" || e.type === "item.updated");
  const boardIds = [...new Set(changes.map((e) => e.payload.boardId).filter((b): b is string => typeof b === "string"))];
  if (boardIds.length === 0) return n;
  // Every active mailbox that works with a changed board, once for each such board.
  const boxes = await tx.select({ id: mailboxBoards.mailboxId, boardId: mailboxBoards.boardId }).from(mailboxBoards)
    .innerJoin(mailboxes, eq(mailboxes.id, mailboxBoards.mailboxId))
    .where(and(eq(mailboxBoards.accountId, accountId), eq(mailboxes.accountId, accountId), eq(mailboxes.status, "active"), inArray(mailboxBoards.boardId, boardIds)));
  if (boxes.length === 0) return n;
  const cols = await tx.select({ id: columns.id, boardId: columns.boardId }).from(columns)
    .where(and(eq(columns.accountId, accountId), eq(columns.type, "email"), inArray(columns.boardId, [...new Set(boxes.map((b) => b.boardId))])));
  if (cols.length === 0) return n;

  const byBoard = new Map<string, Set<string>>();
  const add = (boardId: string, value: unknown) => {
    if (typeof value !== "string" || !value.trim()) return;
    byBoard.set(boardId, (byBoard.get(boardId) ?? new Set()).add(normalizeAddress(value)));
  };
  // item.created carries no values: read them.
  const createdIds = changes.filter((e) => e.type === "item.created").map((e) => String(e.payload.itemId));
  const created = createdIds.length
    ? await tx.select({ boardId: items.boardId, values: items.values }).from(items).where(and(eq(items.accountId, accountId), inArray(items.id, createdIds)))
    : [];
  for (const row of created) for (const c of cols) if (c.boardId === row.boardId) add(row.boardId, row.values[c.id]);
  for (const e of changes) {
    if (e.type !== "item.updated") continue;
    const changed = e.payload.changes as Record<string, { to: unknown }> | undefined;
    if (!changed) continue;
    for (const c of cols) if (c.boardId === e.payload.boardId && changed[c.id]) add(c.boardId, changed[c.id]!.to);
  }
  const byMailbox = new Map<string, Set<string>>();
  for (const box of boxes) {
    for (const address of byBoard.get(box.boardId) ?? []) byMailbox.set(box.id, (byMailbox.get(box.id) ?? new Set()).add(address));
  }
  for (const [mailboxId, addresses] of byMailbox) n += await enqueueBackfill(tx, accountId, mailboxId, [...addresses]);
  return n;
}
