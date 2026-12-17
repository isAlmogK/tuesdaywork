import { and, asc, eq, inArray, isNull, ne } from "drizzle-orm";
import { z } from "zod";
import { decryptSecret, encryptSecret } from "../ai/crypto.ts";
import { lookupSources } from "../db/schema/lookup.ts";
import { emailMessages, MAILBOX_STATUSES, mailboxBoards, mailboxes } from "../db/schema/mail.ts";
import { boards } from "../db/schema/work.ts";
import { instantlyWarmupTag } from "../lookup/instantly.ts";
import { LookupRefused } from "../lookup/types.ts";
import { loadAddressBook, mailboxBoardIds, normalizeAddress } from "../mailbox/match.ts";
import { enqueueBackfill } from "../mailbox/queue.ts";
import { checkMailboxRoom } from "../plans/lock.ts";
import { type MailboxApi, MailboxRefused, type MailboxRuntime, type MailCredentials, type MailFolderState } from "../mailbox/types.ts";
import { defineAction } from "../runtime/define.ts";
import { conflict, invalid, notFound, unavailable } from "../runtime/errors.ts";
import type { ActionContext } from "../runtime/types.ts";
import { loadBoard } from "./boards.ts";
import { NO_LOOKUP_KEY } from "./lookup-sources.ts";

const Id = z.uuid();
const UI_ONLY = "Connect and change mailboxes in Tuesday: Settings → Email.";
export const NO_MAIL_KEY = "Email needs TUESDAY_SECRET_KEY on the server.";

export const NEW_PEOPLE_BOARD = "The board for new people must be one of the mailbox's boards.";
export const NO_INSTANTLY = "Add an Instantly lookup first.";
export const INSTANTLY_UNKNOWN_MAILBOX = "Instantly doesn't know this mailbox.";
export const INSTANTLY_NO_TAG = "Instantly has no warm-up tag for this mailbox.";

/** boardId and boardName are the board for new people; boards are every live board the mailbox works with. */
const MailboxSchema = z.object({
  id: z.string(), address: z.string(), name: z.string(), signature: z.string(), boardId: z.string().nullable(), boardName: z.string().nullable(),
  boards: z.array(z.object({ id: z.string(), name: z.string(), isDefault: z.boolean() })), warmupTag: z.string(), readWithAi: z.boolean(),
  status: z.enum(MAILBOX_STATUSES), lastError: z.string().nullable(), lastSyncedAt: z.string().nullable(), connectedBy: z.string().nullable(),
});

const Name = z.string().trim().min(1).max(100);
const WarmupTag = z.string().trim().max(100);
const BoardIds = z.array(Id).max(50);
const Signature = z.string().max(2000);
/** Google shows an app password in four groups; the spaces aren't part of it. */
const Password = z.string().min(1).max(200).transform((p) => p.replace(/\s/g, ""));

function runtime(ctx: ActionContext): MailboxRuntime {
  if (!ctx.mailboxes) throw unavailable(NO_MAIL_KEY);
  return ctx.mailboxes;
}

/** The mailbox without its secret, with its live boards. */
async function listMailboxes(ctx: ActionContext, mailboxId?: string) {
  const rows = await ctx.tx.select({ m: mailboxes, boardName: boards.name }).from(mailboxes)
    .leftJoin(boards, and(eq(boards.id, mailboxes.boardId), ctx.own(boards), isNull(boards.deletedAt)))
    .where(and(ctx.own(mailboxes), mailboxId ? eq(mailboxes.id, mailboxId) : undefined))
    .orderBy(asc(mailboxes.createdAt));
  const links = rows.length === 0 ? [] : await ctx.tx
    .select({ mailboxId: mailboxBoards.mailboxId, id: boards.id, name: boards.name, isDefault: mailboxBoards.isDefault })
    .from(mailboxBoards).innerJoin(boards, eq(boards.id, mailboxBoards.boardId))
    .where(and(ctx.own(mailboxBoards), ctx.own(boards), isNull(boards.deletedAt), inArray(mailboxBoards.mailboxId, rows.map((r) => r.m.id))))
    .orderBy(asc(boards.createdAt), asc(boards.id));
  return rows.map(({ m, boardName }) => ({
    id: m.id, address: m.address, name: m.name, signature: m.signature, boardId: boardName === null ? null : m.boardId, boardName,
    boards: links.filter((l) => l.mailboxId === m.id).map(({ id, name, isDefault }) => ({ id, name, isDefault })), warmupTag: m.warmupTag,
    readWithAi: m.readWithAi,
    status: m.status, lastError: m.lastError, lastSyncedAt: m.lastSyncedAt?.toISOString() ?? null, connectedBy: m.connectedBy,
  }));
}

export async function loadMailbox(ctx: ActionContext, mailboxId: string) {
  const [row] = await ctx.tx.select().from(mailboxes).where(and(ctx.own(mailboxes), eq(mailboxes.id, mailboxId)));
  if (!row) throw notFound("Mailbox");
  return row;
}

/** Signs in over IMAP and SMTP. A refusal is the caller's to fix (invalid, on the password field); anything else is Google's. */
async function signIn(api: MailboxApi, creds: MailCredentials): Promise<MailFolderState> {
  let reader;
  try {
    reader = await api.open(creds);
    const state = await reader.state();
    await api.verifySend(creds);
    return state;
  } catch (err) {
    if (err instanceof MailboxRefused) throw invalid(err.reason, { field: "password" });
    throw unavailable("Couldn't reach Google. Try again in a minute.");
  } finally {
    await reader?.close().catch(() => {});
  }
}

/** Queues a history pull for every address on these boards and reports the jobs, so the kick runs them. */
async function pullBoardHistory(ctx: ActionContext, mailboxId: string, boardIds: string[]) {
  if (boardIds.length === 0) return;
  const jobs = await enqueueBackfill(ctx.tx, ctx.accountId, mailboxId, [...(await loadAddressBook(ctx, boardIds, boardIds[0]!)).keys()]);
  if (jobs > 0) ctx.emit("mailbox.queued", { jobs });
}

/**
 * The boards a mailbox will work with: each the team's and live, the board for new people among them. None is allowed:
 * the mailbox is connected and reads nothing until it gets a board. A mailbox with no board has no board for new people.
 */
async function resolveBoards(ctx: ActionContext, boardIds: string[], newPeopleBoardId: string | null): Promise<string[]> {
  const unique = [...new Set(boardIds)];
  for (const id of unique) await loadBoard(ctx, id);
  if (unique.length === 0 ? newPeopleBoardId !== null : !newPeopleBoardId || !unique.includes(newPeopleBoardId)) {
    throw invalid(NEW_PEOPLE_BOARD, { field: "boardId" });
  }
  return unique;
}

/**
 * A board with mailboxes and no default gets its oldest mailbox as the default: the first mailbox a board gets, or the
 * one left longest after its default was removed.
 */
async function fillDefaults(ctx: ActionContext, boardIds: string[]) {
  for (const boardId of boardIds) {
    const [has] = await ctx.tx.select({ id: mailboxBoards.mailboxId }).from(mailboxBoards)
      .where(and(ctx.own(mailboxBoards), eq(mailboxBoards.boardId, boardId), eq(mailboxBoards.isDefault, true))).limit(1);
    if (has) continue;
    const [oldest] = await ctx.tx.select({ id: mailboxBoards.mailboxId }).from(mailboxBoards)
      .innerJoin(mailboxes, eq(mailboxes.id, mailboxBoards.mailboxId))
      .where(and(ctx.own(mailboxBoards), ctx.own(mailboxes), eq(mailboxBoards.boardId, boardId)))
      .orderBy(asc(mailboxes.createdAt), asc(mailboxes.id)).limit(1);
    if (!oldest) continue;
    await ctx.tx.update(mailboxBoards).set({ isDefault: true })
      .where(and(ctx.own(mailboxBoards), eq(mailboxBoards.mailboxId, oldest.id), eq(mailboxBoards.boardId, boardId)));
  }
}

/** Makes the mailbox's boards exactly these. Returns the boards it gained. */
async function setBoards(ctx: ActionContext, mailboxId: string, boardIds: string[]): Promise<string[]> {
  const current = (await ctx.tx.select({ boardId: mailboxBoards.boardId }).from(mailboxBoards)
    .where(and(ctx.own(mailboxBoards), eq(mailboxBoards.mailboxId, mailboxId)))).map((r) => r.boardId);
  const added = boardIds.filter((id) => !current.includes(id));
  const removed = current.filter((id) => !boardIds.includes(id));
  if (removed.length > 0) {
    await ctx.tx.delete(mailboxBoards).where(and(ctx.own(mailboxBoards), eq(mailboxBoards.mailboxId, mailboxId), inArray(mailboxBoards.boardId, removed)));
  }
  if (added.length > 0) await ctx.tx.insert(mailboxBoards).values(added.map((boardId) => ({ accountId: ctx.accountId, mailboxId, boardId })));
  await fillDefaults(ctx, [...added, ...removed]);
  return added;
}

export const mailboxesList = defineAction({
  name: "mailboxes.list",
  description: "The team's connected mailboxes (Settings → Email): address, the boards each works with (isDefault: the board's default " +
    "mailbox for new emails), the board for new people (boardId), the warm-up tag, and whether it is active, paused or needs attention. available is false when the server has no TUESDAY_SECRET_KEY. Never returns a password.",
  input: z.object({}),
  output: z.object({ available: z.boolean(), mailboxes: z.array(MailboxSchema) }),
  kind: "read",
  role: "member",
  async run(ctx) {
    return { available: ctx.mailboxes !== undefined, mailboxes: await listMailboxes(ctx) };
  },
});

export const mailboxesConnect = defineAction({
  name: "mailboxes.connect",
  description: "Connect a Google mailbox with an app password. It works with boardIds (default: just boardId); boardId is the board for new " +
    "people and must be one of them. With no board it is connected and reads nothing until mailboxes.update gives it one. " +
    "readWithAi (default true): each received email's text goes to Anthropic with the team's key, to label it. " +
    "Tuesday signs in over IMAP and SMTP before it stores anything. On Tuesday Cloud a team past its plan's mailbox limit is refused.",
  input: z.object({
    address: z.string().trim().pipe(z.email()), name: Name, password: Password, signature: Signature.default(""), boardId: Id.optional(), boardIds: BoardIds.optional(),
    readWithAi: z.boolean().default(true),
  }),
  output: MailboxSchema,
  kind: "write",
  role: "admin",
  uiOnly: UI_ONLY,
  async run(ctx, input) {
    const rt = runtime(ctx);
    const address = normalizeAddress(input.address);
    const boardIds = await resolveBoards(ctx, input.boardIds ?? (input.boardId ? [input.boardId] : []), input.boardId ?? null);
    const [taken] = await ctx.tx.select({ id: mailboxes.id }).from(mailboxes).where(and(ctx.own(mailboxes), eq(mailboxes.address, address)));
    if (taken) throw conflict("That mailbox is already connected.");
    // Before Google is asked: nothing is sent for a mailbox the plan has no room for.
    await checkMailboxRoom(ctx);
    const state = await signIn(rt.api, { address, password: input.password });
    const [row] = await ctx.tx.insert(mailboxes).values({
      accountId: ctx.accountId, boardId: input.boardId ?? null, address, name: input.name, signature: input.signature, readWithAi: input.readWithAi,
      secret: encryptSecret(input.password, rt.secret), connectedBy: ctx.actor.userId,
      // A new mailbox starts at its newest message; older mail comes only through the history pull.
      cursor: { uidValidity: state.uidValidity, lastUid: state.uidNext - 1 },
    }).returning({ id: mailboxes.id });
    await setBoards(ctx, row!.id, boardIds);
    await pullBoardHistory(ctx, row!.id, boardIds);
    return (await listMailboxes(ctx, row!.id))[0]!;
  },
});

export const mailboxesUpdate = defineAction({
  name: "mailboxes.update",
  description: "Change a connected mailbox: the name recipients see, the signature, the warm-up tag, the boards it works with (boardIds, " +
    "which must include the board for new people; an empty list leaves it with no board, reading nothing), the board for new people (boardId; given alone, the mailbox also works with it), or a new " +
    "app password (which makes a mailbox that needs attention active again), or whether received emails are read with AI (readWithAi: their " +
    "text goes to Anthropic with the team's key, to label them). A board it gains gets a history pull.",
  input: z.object({
    mailboxId: Id, name: Name.optional(), signature: Signature.optional(), boardId: Id.optional(), boardIds: BoardIds.optional(),
    warmupTag: WarmupTag.optional(), password: Password.optional(), readWithAi: z.boolean().optional(),
  }),
  output: MailboxSchema,
  kind: "write",
  role: "admin",
  uiOnly: UI_ONLY,
  async run(ctx, input) {
    const rt = runtime(ctx);
    const row = await loadMailbox(ctx, input.mailboxId);
    const board = input.boardId ? await loadBoard(ctx, input.boardId) : null;
    // No boards: the board for new people goes with them, unless the call names one (which is refused).
    const cleared = input.boardIds?.length === 0;
    const boardIds = input.boardIds !== undefined
      ? await resolveBoards(ctx, input.boardIds, board?.id ?? (cleared ? null : row.boardId))
      : board ? [...new Set([...await mailboxBoardIds(ctx, row.id), board.id])] : null;
    if (input.password) await signIn(rt.api, { address: row.address, password: input.password });
    // A new password ends "needs attention"; a board, or no boards at all, ends "paused".
    const active = input.password !== undefined || (row.status === "paused" && (board !== null || cleared));
    const set = {
      ...(input.name !== undefined ? { name: input.name } : {}),
      ...(input.signature !== undefined ? { signature: input.signature } : {}),
      ...(board ? { boardId: board.id } : cleared ? { boardId: null } : {}),
      ...(input.warmupTag !== undefined ? { warmupTag: input.warmupTag } : {}),
      ...(input.readWithAi !== undefined ? { readWithAi: input.readWithAi } : {}),
      ...(input.password ? { secret: encryptSecret(input.password, rt.secret) } : {}),
      ...(active ? { status: "active" as const, lastError: null } : {}),
    };
    // A change of boards alone touches only mailbox_boards.
    if (Object.keys(set).length > 0) await ctx.tx.update(mailboxes).set(set).where(and(ctx.own(mailboxes), eq(mailboxes.id, row.id)));
    if (boardIds) await pullBoardHistory(ctx, row.id, await setBoards(ctx, row.id, boardIds));
    return (await listMailboxes(ctx, row.id))[0]!;
  },
});

export const mailboxesDisconnect = defineAction({
  name: "mailboxes.disconnect",
  description: "Disconnect a mailbox: deletes it, its stored password and the replies it kept from people on no board. Emails already on items stay. Ask the user to confirm first.",
  input: z.object({ mailboxId: Id }),
  output: z.object({ disconnected: z.literal(true) }),
  kind: "destructive",
  role: "admin",
  uiOnly: UI_ONLY,
  async run(ctx, input) {
    const row = await loadMailbox(ctx, input.mailboxId);
    const boardIds = (await ctx.tx.select({ boardId: mailboxBoards.boardId }).from(mailboxBoards)
      .where(and(ctx.own(mailboxBoards), eq(mailboxBoards.mailboxId, row.id)))).map((r) => r.boardId);
    // Conversations kept with no item are shown only through their mailbox: without it nobody could open them again.
    await ctx.tx.delete(emailMessages).where(and(ctx.own(emailMessages), eq(emailMessages.mailboxId, row.id), isNull(emailMessages.itemId)));
    await ctx.tx.delete(mailboxes).where(and(ctx.own(mailboxes), eq(mailboxes.id, row.id)));
    await fillDefaults(ctx, boardIds);
    return { disconnected: true as const };
  },
});

export const mailboxesSetBoardDefault = defineAction({
  name: "mailboxes.setBoardDefault",
  description: "Make a mailbox the board's default for new emails. The mailbox must work with the board.",
  input: z.object({ boardId: Id, mailboxId: Id }),
  output: z.object({ mailboxId: z.string() }),
  kind: "write",
  role: "admin",
  uiOnly: UI_ONLY,
  async run(ctx, input) {
    const box = await loadMailbox(ctx, input.mailboxId);
    const board = await loadBoard(ctx, input.boardId);
    const [link] = await ctx.tx.select({ id: mailboxBoards.mailboxId }).from(mailboxBoards)
      .where(and(ctx.own(mailboxBoards), eq(mailboxBoards.mailboxId, box.id), eq(mailboxBoards.boardId, board.id)));
    if (!link) throw invalid(`${box.address} doesn't work with ${board.name}.`, { field: "mailboxId" });
    await ctx.tx.update(mailboxBoards).set({ isDefault: false })
      .where(and(ctx.own(mailboxBoards), eq(mailboxBoards.boardId, board.id), eq(mailboxBoards.isDefault, true), ne(mailboxBoards.mailboxId, box.id)));
    await ctx.tx.update(mailboxBoards).set({ isDefault: true })
      .where(and(ctx.own(mailboxBoards), eq(mailboxBoards.mailboxId, box.id), eq(mailboxBoards.boardId, board.id)));
    return { mailboxId: box.id };
  },
});

export const mailboxesReadWarmupTag = defineAction({
  name: "mailboxes.readWarmupTag",
  description: "Read a mailbox's warm-up tag from Instantly, through the team's first Instantly lookup, for Settings → Email to fill in. " +
    "It saves nothing (mailboxes.update saves the tag). With no tag, reason says why. Never returns the lookup's key.",
  input: z.object({ mailboxId: Id }),
  output: z.object({ tag: z.string().nullable(), reason: z.string().nullable() }),
  kind: "read",
  role: "admin",
  async run(ctx, input) {
    const box = await loadMailbox(ctx, input.mailboxId);
    const [source] = await ctx.tx.select().from(lookupSources)
      .where(and(ctx.own(lookupSources), eq(lookupSources.kind, "instantly"), eq(lookupSources.status, "active")))
      .orderBy(asc(lookupSources.createdAt), asc(lookupSources.id)).limit(1);
    if (!source) return { tag: null, reason: NO_INSTANTLY };
    if (!ctx.lookups) throw unavailable(NO_LOOKUP_KEY);
    let tag: string | null;
    try {
      tag = await instantlyWarmupTag(ctx.lookups.fetch, decryptSecret(source.secret, ctx.lookups.secret), box.address);
    } catch (err) {
      if (err instanceof LookupRefused) throw invalid(`${err.reason}. Check the key in Settings → Email.`);
      throw unavailable("Couldn't reach Instantly. Try again in a minute.");
    }
    if (tag === null) return { tag: null, reason: INSTANTLY_UNKNOWN_MAILBOX };
    return tag ? { tag, reason: null } : { tag: null, reason: INSTANTLY_NO_TAG };
  },
});
