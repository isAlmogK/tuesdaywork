import { and, asc, eq, inArray, isNull, or } from "drizzle-orm";
import type { OwnTx } from "../automations/own.ts";
import { mailboxBoards } from "../db/schema/mail.ts";
import { boards, columns, items } from "../db/schema/work.ts";
import type { MailEnvelope } from "./types.ts";

/** Addresses are compared trimmed and lower-cased. */
export const normalizeAddress = (s: string) => s.trim().toLowerCase();

/** Where a message goes: the item, and the subitem (a contact) whose Email value matched, if one did. */
export interface Owner { itemId: string; contactItemId: string | null }
/** name is the item's or the subitem's name, for the composer's To list; boardId is the item's board. */
export interface BookEntry extends Owner { name: string; boardId: string }
export type AddressBook = Map<string, BookEntry>;

interface Row { id: string; parentId: string | null; boardId: string; name: string; values: Record<string, unknown> }
interface EmailColumn { id: string; boardId: string; scope: "item" | "subitem" }

const emailColumns = ({ tx, own }: OwnTx, boardIds: string[]): Promise<EmailColumn[]> =>
  boardIds.length === 0 ? Promise.resolve([]) : tx.select({ id: columns.id, boardId: columns.boardId, scope: columns.scope }).from(columns)
    .where(and(own(columns), inArray(columns.boardId, boardIds), eq(columns.type, "email")));

/** rows come in order of precedence, so the first item to hold an address keeps it. */
function collect(rows: Row[], cols: EmailColumn[], book: AddressBook = new Map()): AddressBook {
  const liveParents = new Set(rows.filter((r) => !r.parentId).map((r) => r.id));
  for (const row of rows) {
    // A subitem counts only under a live item.
    if (row.parentId && !liveParents.has(row.parentId)) continue;
    for (const col of cols) {
      if (col.boardId !== row.boardId || col.scope !== (row.parentId ? "subitem" : "item")) continue;
      const value = row.values[col.id];
      if (typeof value !== "string" || !value.trim()) continue;
      const key = normalizeAddress(value);
      if (!book.has(key)) book.set(key, { itemId: row.parentId ?? row.id, contactItemId: row.parentId ? row.id : null, name: row.name, boardId: row.boardId });
    }
  }
  return book;
}

const rowFields = { id: items.id, parentId: items.parentId, boardId: items.boardId, name: items.name, values: items.values };

const liveRows = (ctx: OwnTx, boardIds: string[]): Promise<Row[]> => ctx.tx.select(rowFields).from(items)
  .where(and(ctx.own(items), inArray(items.boardId, boardIds), isNull(items.deletedAt)))
  .orderBy(asc(items.createdAt), asc(items.id));

/**
 * Every Email value on the live items and subitems of a mailbox's boards. firstBoardId (the board for new people) is
 * read first, so an address it holds is its own; on the other boards the item created first keeps an address. Loaded
 * once per run: fine for thousands of items, slow beyond that (a known limit in the spec).
 */
export async function loadAddressBook(ctx: OwnTx, boardIds: string[], firstBoardId: string): Promise<AddressBook> {
  const others = [...new Set(boardIds)].filter((id) => id !== firstBoardId);
  const cols = await emailColumns(ctx, [firstBoardId, ...others]);
  if (cols.length === 0) return new Map();
  const book = collect(await liveRows(ctx, [firstBoardId]), cols);
  return others.length === 0 ? book : collect(await liveRows(ctx, others), cols, book);
}

/** The live boards a mailbox works with. */
export async function mailboxBoardIds(ctx: OwnTx, mailboxId: string): Promise<string[]> {
  const rows = await ctx.tx.select({ boardId: mailboxBoards.boardId }).from(mailboxBoards)
    .innerJoin(boards, eq(boards.id, mailboxBoards.boardId))
    .where(and(ctx.own(mailboxBoards), ctx.own(boards), eq(mailboxBoards.mailboxId, mailboxId), isNull(boards.deletedAt)))
    .orderBy(asc(boards.createdAt), asc(boards.id));
  return rows.map((r) => r.boardId);
}

/** The Email values on one item and its subitems, whoever else on the board shares them. */
export async function itemAddressBook(ctx: OwnTx, boardId: string, itemId: string): Promise<AddressBook> {
  const cols = await emailColumns(ctx, [boardId]);
  if (cols.length === 0) return new Map();
  const rows = await ctx.tx.select(rowFields).from(items)
    .where(and(ctx.own(items), isNull(items.deletedAt), or(eq(items.id, itemId), eq(items.parentId, itemId))))
    .orderBy(asc(items.createdAt), asc(items.id));
  return collect(rows, cols);
}

/** other is the other person's address: the sender of received mail, the matched (else first) recipient of sent mail. */
export interface Match { direction: "in" | "out"; owner: Owner | null; other: string }

/** A message whose From is the mailbox's own address is sent mail; every other message is received mail. */
export function matchEnvelope(env: Pick<MailEnvelope, "from" | "to" | "cc">, mailboxAddress: string, book: AddressBook): Match {
  const from = env.from ? normalizeAddress(env.from.address) : "";
  if (from === normalizeAddress(mailboxAddress)) {
    const recipients = [...env.to, ...env.cc].map((a) => normalizeAddress(a.address));
    const hit = recipients.find((a) => book.has(a));
    return { direction: "out", owner: hit ? book.get(hit)! : null, other: hit ?? recipients[0] ?? "" };
  }
  return { direction: "in", owner: book.get(from) ?? null, other: from };
}
