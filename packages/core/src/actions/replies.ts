import { and, asc, count, desc, eq, gte, inArray, isNotNull, isNull, lte, ne, or, sql } from "drizzle-orm";
import { z } from "zod";
import { ENGAGED_LABELS, REPLY_LABELS } from "../automation-text.ts";
import { automations, jobs } from "../db/schema/automations.ts";
import { type EmailMessageRow, emailMessages } from "../db/schema/mail.ts";
import { boards, columns, items } from "../db/schema/work.ts";
import { replySnippet } from "../email-text.ts";
import { loadAddressBook, normalizeAddress } from "../mailbox/match.ts";
import { queueUnknownSender } from "../mailbox/unknown.ts";
import { defineAction } from "../runtime/define.ts";
import { invalid, notFound } from "../runtime/errors.ts";
import type { ActionContext } from "../runtime/types.ts";
import { loadBoard } from "./boards.ts";
import { AddressSchema, ThreadSchema, toThreads } from "./emails.ts";
import { itemsCreate } from "./items.ts";
import { loadMailbox } from "./mailboxes.ts";

const Id = z.uuid();
export const REPLIES_PAGE = 50;

/**
 * A conversation: one mailbox and one thread. Its row comes from its latest message; from, messageId, snippet, autoReply,
 * done, label, reason and followUpOn come from its latest received message. label is null until the AI has read it (it
 * counts as needs_look) and when nobody has replied.
 */
export const ReplySchema = z.object({
  mailboxId: z.string(), mailboxAddress: z.string(), threadKey: z.string(), messageId: z.string().nullable(),
  boardId: z.string(), boardName: z.string(), itemId: z.string().nullable(), itemName: z.string().nullable(),
  from: AddressSchema, subject: z.string(), snippet: z.string(), lastAt: z.string(),
  receivedLast: z.boolean(), autoReply: z.boolean(), done: z.boolean(), count: z.number(),
  label: z.enum(REPLY_LABELS).nullable(), reason: z.string(), followUpOn: z.string().nullable(),
});
type Reply = z.infer<typeof ReplySchema>;

const ConversationKey = z.object({ mailboxId: Id, threadKey: z.string().min(1).max(500) });

/** The message that stands for a conversation: its newest, leaving out one that wasn't sent (the person still waits). */
const LATEST_ORDER = [desc(emailMessages.sentAt), desc(emailMessages.createdAt), desc(emailMessages.id)] as const;
const counts = (r: EmailMessageRow) => r.status !== "failed";

/** Paging key: (the latest message's sent_at, its id), newest first, with the full-precision time from the database. */
const CURSOR = /^(\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{6}Z)_([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})$/i;
function parseCursor(cursor: string) {
  const m = CURSOR.exec(cursor);
  const at = m ? new Date(m[1]!) : null;
  if (!m || !at || Number.isNaN(at.getTime()) || at.toISOString().slice(0, 23) !== m[1]!.slice(0, 23)) throw invalid("cursor must be the nextCursor of a previous page");
  return { at: m[1]!, id: m[2]! };
}

/**
 * A column of a conversation's latest received message. Written out: inside a select drizzle leaves a column's table
 * off, which would point it at r.
 */
const ofLatestReceived = <T>(column: "label" | "created_at" | "sent_at", as: string) =>
  sql<T>`(select r.${sql.raw(column)} from email_messages r where r.account_id = email_messages.account_id
    and r.mailbox_id = email_messages.mailbox_id and r.thread_key = email_messages.thread_key and r.direction = 'in'
    order by r.sent_at desc, r.created_at desc, r.id desc limit 1)`.as(as);

/** The Auto view: out of office, automatic replies and mail that isn't about the sale. */
const AUTO_LABELS = ["out_of_office", "auto_reply", "not_relevant"] as const;
/** Mail that isn't the person writing: its header said so, or it was read as one of the Auto view's labels. */
const automatic = (r: Pick<EmailMessageRow, "autoReply" | "label">) => r.autoReply || (AUTO_LABELS as readonly string[]).includes(r.label ?? "");
/**
 * The received message a conversation's done goes by: its latest, passing over automatic ones nobody marked. An out of
 * office that meets a follow-up doesn't bring a done conversation back; a message from the person does.
 */
const doneBy = (rows: EmailMessageRow[]) => rows.findLast((r) => r.direction === "in" && (r.handledAt != null || !automatic(r)));
/** doneBy's handled_at, in SQL. */
const DONE_AT = sql<Date | null>`(select r.handled_at from email_messages r where r.account_id = email_messages.account_id
  and r.mailbox_id = email_messages.mailbox_id and r.thread_key = email_messages.thread_key and r.direction = 'in'
  and (r.handled_at is not null or not (r.auto_reply or coalesce(r.label in (${sql.raw(AUTO_LABELS.map((l) => `'${l}'`).join(", "))}), false)))
  order by r.sent_at desc, r.created_at desc, r.id desc limit 1)`.as("received_handled_at");

/**
 * Each conversation's latest message, of mailboxes still connected, with what the views read from its received
 * messages: the latest one's label, and when it was stored and sent (the summary view), and when the conversation was
 * marked done (DONE_AT, whoever wrote last).
 */
function latestMessages(ctx: ActionContext) {
  return ctx.tx.selectDistinctOn([emailMessages.mailboxId, emailMessages.threadKey], {
    id: emailMessages.id, mailboxId: emailMessages.mailboxId, threadKey: emailMessages.threadKey, boardId: emailMessages.boardId,
    itemId: emailMessages.itemId, direction: emailMessages.direction, autoReply: emailMessages.autoReply, handledAt: emailMessages.handledAt,
    sentAt: emailMessages.sentAt,
    receivedLabel: ofLatestReceived<string | null>("label", "received_label"),
    receivedHandledAt: DONE_AT,
    receivedStoredAt: ofLatestReceived<Date | null>("created_at", "received_stored_at"),
    receivedSentAt: ofLatestReceived<Date | null>("sent_at", "received_sent_at"),
    at: sql<string>`to_char(${emailMessages.sentAt} at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.US"Z"')`.as("at"),
  }).from(emailMessages)
    .where(and(ctx.own(emailMessages), isNotNull(emailMessages.mailboxId), ne(emailMessages.status, "failed")))
    .orderBy(emailMessages.mailboxId, emailMessages.threadKey, ...LATEST_ORDER)
    .as("latest");
}

/** Builds a conversation's row from its messages, oldest first. */
function toReply(rows: EmailMessageRow[], names: { boardName: string; itemName: string | null }): Reply {
  const latest = rows.findLast(counts) ?? rows.at(-1)!;
  const received = rows.findLast((r) => r.direction === "in");
  const other = received ? { address: received.fromAddress, name: received.fromName } : latest.to[0] ?? { address: "", name: "" };
  return {
    mailboxId: latest.mailboxId!, mailboxAddress: latest.mailboxAddress, threadKey: latest.threadKey, messageId: received?.id ?? null,
    boardId: latest.boardId, boardName: names.boardName, itemId: latest.itemId, itemName: latest.itemId ? names.itemName : null,
    from: { address: other.address, name: other.name }, subject: rows[0]!.subject, snippet: received ? replySnippet(received.bodyText) : "",
    lastAt: latest.sentAt.toISOString(), receivedLast: latest.direction === "in", autoReply: received?.autoReply ?? false,
    done: doneBy(rows)?.handledAt != null, count: rows.length,
    label: received?.label ?? null, reason: received?.labelReason ?? "", followUpOn: received?.followUpOn ?? null,
  };
}

const threadOrder = [asc(emailMessages.sentAt), asc(emailMessages.createdAt), asc(emailMessages.id)] as const;

/**
 * One conversation, its messages oldest first. Another team's mailbox, a thread with no messages, and a conversation on a
 * board or item in the trash are not found.
 */
async function loadConversation(ctx: ActionContext, mailboxId: string, threadKey: string) {
  const box = await loadMailbox(ctx, mailboxId);
  const rows = await ctx.tx.select().from(emailMessages)
    .where(and(ctx.own(emailMessages), eq(emailMessages.mailboxId, box.id), eq(emailMessages.threadKey, threadKey))).orderBy(...threadOrder);
  const latest = rows.findLast(counts) ?? rows.at(-1);
  if (!latest) throw notFound("Conversation");
  const [board] = await ctx.tx.select({ name: boards.name }).from(boards)
    .where(and(ctx.own(boards), eq(boards.id, latest.boardId), isNull(boards.deletedAt)));
  if (!board) throw notFound("Conversation");
  let itemName: string | null = null;
  if (latest.itemId) {
    const [item] = await ctx.tx.select({ name: items.name }).from(items).where(and(ctx.own(items), eq(items.id, latest.itemId), isNull(items.deletedAt)));
    if (!item) throw notFound("Conversation");
    itemName = item.name;
  }
  return { box, rows, latest, reply: toReply(rows, { boardName: board.name, itemName }) };
}

/** The Not interested view: a no, and a request not to be written to again. */
const NO_LABELS = ["not_interested", "remove_me"] as const;

export const repliesList = defineAction({
  name: "replies.list",
  description: "Email conversations, one row per mailbox and thread, newest first, 50 a page (nextCursor continues). view needs_you (default) " +
    "shows conversations whose latest message was received, isn't an automatic reply, isn't marked done and that the AI labelled engaged " +
    "(hot, interested, question, not_now, referral, needs_look, or not read yet); all shows every one somebody replied in that isn't marked done, also when the mailbox wrote last (a conversation nobody " +
    "answered is on its item, not here); done shows the ones marked done (replies.markDone), which an automatic reply after it doesn't undo; " +
    "not_interested (with remove_me: asked to be removed) and auto (out_of_office, auto_reply, not_relevant) show conversations whose latest received message has those labels; " +
    "summary (needs from and to) shows what a replies summary counted for that period: conversations whose latest received message was stored in it, done or not. " +
    "Filter by mailboxId, boardId and the latest message's time (from, to; under summary they are the period). itemId is null for a reply kept from someone on no board. needsYou " +
    "counts Needs you, whatever the view and filters. Read a conversation with replies.get; change a label with replies.setLabel.",
  input: z.object({
    view: z.enum(["needs_you", "all", "done", "not_interested", "auto", "summary"]).default("needs_you"), mailboxId: Id.optional(), boardId: Id.optional(),
    from: z.iso.datetime({ offset: true }).optional(), to: z.iso.datetime({ offset: true }).optional(), cursor: z.string().optional(),
  }),
  output: z.object({ replies: z.array(ReplySchema), nextCursor: z.string().nullable(), needsYou: z.number() }),
  kind: "read",
  role: "member",
  async run(ctx, input) {
    if (input.mailboxId) await loadMailbox(ctx, input.mailboxId);
    if (input.boardId) await loadBoard(ctx, input.boardId);
    const summary = input.view === "summary";
    if (summary && !(input.from && input.to)) throw invalid("view summary needs from and to");
    const before = input.cursor ? parseCursor(input.cursor) : null;
    const latest = latestMessages(ctx);
    // On a live board, and on a live item when it has one.
    const live = or(isNull(latest.itemId), isNull(items.deletedAt));
    const needsYou = and(eq(latest.direction, "in"), eq(latest.autoReply, false), isNull(latest.handledAt),
      or(isNull(latest.receivedLabel), inArray(latest.receivedLabel, [...ENGAGED_LABELS])));
    const views = {
      // All is replies: a conversation nobody answered isn't one (and can't be marked done), so it stays on its item.
      needs_you: needsYou, all: and(isNotNull(latest.receivedSentAt), isNull(latest.receivedHandledAt)), done: isNotNull(latest.receivedHandledAt),
      not_interested: inArray(latest.receivedLabel, [...NO_LABELS]), auto: inArray(latest.receivedLabel, [...AUTO_LABELS]),
      // The replies summary's own rule (writeReplySummary): stored in the period, and labelled or sent in it, so a
      // history pull's old mail stays out.
      summary: and(
        sql`${latest.receivedStoredAt} > ${input.from ?? null}::timestamptz`, sql`${latest.receivedStoredAt} <= ${input.to ?? null}::timestamptz`,
        or(isNotNull(latest.receivedLabel), sql`${latest.receivedSentAt} > ${input.from ?? null}::timestamptz`),
      ),
    };
    const conversations = () => ctx.tx.select({
      id: latest.id, mailboxId: latest.mailboxId, threadKey: latest.threadKey, at: latest.at, boardName: boards.name, itemName: items.name,
    }).from(latest)
      .innerJoin(boards, and(ctx.own(boards), eq(boards.id, latest.boardId), isNull(boards.deletedAt)))
      .leftJoin(items, and(ctx.own(items), eq(items.id, latest.itemId)));

    const page = await conversations().where(and(
      live, views[input.view],
      input.mailboxId ? eq(latest.mailboxId, input.mailboxId) : undefined, input.boardId ? eq(latest.boardId, input.boardId) : undefined,
      input.from && !summary ? gte(latest.sentAt, new Date(input.from)) : undefined, input.to && !summary ? lte(latest.sentAt, new Date(input.to)) : undefined,
      before ? sql`(${latest.sentAt}, ${latest.id}) < (${before.at}::timestamptz, ${before.id}::uuid)` : undefined,
    )).orderBy(desc(latest.sentAt), desc(latest.id)).limit(REPLIES_PAGE + 1);

    const [total] = await ctx.tx.select({ n: count() }).from(latest)
      .innerJoin(boards, and(ctx.own(boards), eq(boards.id, latest.boardId), isNull(boards.deletedAt)))
      .leftJoin(items, and(ctx.own(items), eq(items.id, latest.itemId)))
      .where(and(live, needsYou));

    const shown = page.slice(0, REPLIES_PAGE);
    const rows = shown.length === 0 ? [] : await ctx.tx.select().from(emailMessages).where(and(
      ctx.own(emailMessages), inArray(emailMessages.mailboxId, [...new Set(shown.map((p) => p.mailboxId!))]),
      inArray(emailMessages.threadKey, [...new Set(shown.map((p) => p.threadKey))]),
    )).orderBy(...threadOrder);
    const byConversation = new Map<string, EmailMessageRow[]>();
    for (const r of rows) {
      const key = `${r.mailboxId} ${r.threadKey}`;
      byConversation.set(key, [...(byConversation.get(key) ?? []), r]);
    }
    const last = shown.at(-1);
    return {
      replies: shown.map((p) => toReply(byConversation.get(`${p.mailboxId} ${p.threadKey}`)!, { boardName: p.boardName, itemName: p.itemName })),
      nextCursor: page.length > REPLIES_PAGE && last ? `${last.at}_${last.id}` : null,
      needsYou: Number(total?.n ?? 0),
    };
  },
});

export const repliesGet = defineAction({
  name: "replies.get",
  description: "One email conversation (mailboxId and threadKey from replies.list): its row, its messages oldest first with their attachments, " +
    "and the mailbox to answer from. mailbox is null when the mailbox is paused or needs attention: then it can't be answered. Answer with " +
    "emails.send and replyToMessageId (leave out itemId when the conversation has no item).",
  input: ConversationKey,
  output: z.object({
    reply: ReplySchema, thread: ThreadSchema,
    mailbox: z.object({ id: z.string(), address: z.string(), name: z.string(), signature: z.string() }).nullable(),
  }),
  kind: "read",
  role: "member",
  async run(ctx, input) {
    const { box, rows, reply } = await loadConversation(ctx, input.mailboxId, input.threadKey);
    const [thread] = await toThreads(ctx, rows);
    return {
      reply, thread: thread!,
      mailbox: box.status === "active" ? { id: box.id, address: box.address, name: box.name, signature: box.signature } : null,
    };
  },
});

export const repliesMarkDone = defineAction({
  name: "replies.markDone",
  description: "Mark an email conversation done (done: true), so it leaves Needs you and All, or not done (done: false). A new message from the person " +
    "brings it back; an automatic reply (out of office, auto reply, not relevant) doesn't.",
  input: ConversationKey.extend({ done: z.boolean() }),
  output: z.object({ done: z.boolean() }),
  kind: "write",
  role: "member",
  async run(ctx, input) {
    const { rows } = await loadConversation(ctx, input.mailboxId, input.threadKey);
    const received = rows.findLast((r) => r.direction === "in");
    if (!received) throw invalid("Nobody has replied in this conversation yet.");
    // Done marks the latest received message. Not done clears every received one: the marked message can be an
    // earlier one, with automatic replies after it.
    const ids = input.done ? [received.id] : rows.filter((r) => r.direction === "in" && r.handledAt != null).map((r) => r.id);
    if (ids.length > 0) {
      await ctx.tx.update(emailMessages)
        .set(input.done ? { handledAt: new Date(), handledBy: ctx.actor.userId } : { handledAt: null, handledBy: null })
        .where(and(ctx.own(emailMessages), inArray(emailMessages.id, ids)));
    }
    return { done: input.done };
  },
});

export const repliesAddAsLead = defineAction({
  name: "replies.addAsLead",
  description: "Add the person who wrote in an email conversation with no item as a lead on the conversation's board. When the board has an " +
    "email rule (trigger email_from_unknown) its oldest one runs for the latest reply, whatever its conditions say (queued: true, itemId null: " +
    "the item shows in a moment). Otherwise an item named after the sender is made with the address in the board's first Email column (a " +
    "subitem when only subitems have one). The conversation moves onto the item with the next history pull.",
  input: ConversationKey,
  output: z.object({ itemId: z.string().nullable(), queued: z.boolean(), boardName: z.string() }),
  kind: "write",
  role: "member",
  async run(ctx, input) {
    const { box, rows, latest, reply } = await loadConversation(ctx, input.mailboxId, input.threadKey);
    if (latest.itemId) throw invalid(`This conversation is already on ${reply.itemName}.`);
    const received = rows.findLast((r) => r.direction === "in");
    if (!received) throw invalid("Nobody has replied in this conversation yet.");
    const board = await loadBoard(ctx, latest.boardId);

    const [rule] = await ctx.tx.select({ id: automations.id }).from(automations)
      .where(and(ctx.own(automations), eq(automations.boardId, board.id), eq(automations.enabled, true), sql`${automations.trigger}->>'type' = 'email_from_unknown'`))
      .orderBy(asc(automations.createdAt), asc(automations.id)).limit(1);
    if (rule) {
      // One forced run at a time for a message: asking again while it waits adds nothing.
      const [waiting] = await ctx.tx.select({ id: jobs.id }).from(jobs).where(and(
        ctx.own(jobs), eq(jobs.kind, "automation"), inArray(jobs.status, ["queued", "running"]),
        sql`${jobs.payload}->>'automationId' = ${rule.id}`, sql`${jobs.payload}->>'force' = 'true'`,
        sql`${jobs.payload}->'event'->'payload'->>'messageId' = ${received.messageId}`,
      )).limit(1);
      if (!waiting) {
        const queued = await queueUnknownSender(ctx.tx, ctx.accountId, [rule.id], {
          boardId: board.id, mailboxId: box.id, mailbox: box.address, messageId: received.messageId, threadId: received.threadKey, uid: 0,
          from: { address: received.fromAddress, name: received.fromName }, subject: received.subject, date: received.sentAt.toISOString(),
          // Not read yet counts as Needs a look.
          reply: { label: received.label ?? "needs_look", reason: received.labelReason, followUp: received.followUpOn },
        }, { force: true });
        // The action inserted the job itself: report it, so the caller's kick runs it now.
        ctx.emit("mailbox.queued", { jobs: queued });
      }
      return { itemId: null, queued: true, boardName: board.name };
    }

    // Asked a moment ago (a second click, a teammate): the item is there, and the history pull hasn't moved the conversation yet.
    const made = (await loadAddressBook(ctx, [board.id], board.id)).get(normalizeAddress(received.fromAddress));
    if (made) return { itemId: made.itemId, queued: false, boardName: board.name };

    // The board's first Email column, an item's before a subitem's.
    const emailColumns = await ctx.tx.select({ id: columns.id, scope: columns.scope }).from(columns)
      .where(and(ctx.own(columns), eq(columns.boardId, board.id), eq(columns.type, "email"))).orderBy(asc(columns.position));
    const column = emailColumns.find((c) => c.scope === "item") ?? emailColumns[0];
    if (!column) throw invalid(`Add an Email column to ${board.name} first.`);
    const name = (received.fromName.trim() || received.fromAddress).slice(0, 500);
    const values = { [column.id]: received.fromAddress };
    if (column.scope === "item") {
      const item = await itemsCreate.run(ctx, { boardId: board.id, name, values });
      return { itemId: item.id, queued: false, boardName: board.name };
    }
    const item = await itemsCreate.run(ctx, { boardId: board.id, name });
    await itemsCreate.run(ctx, { boardId: board.id, parentId: item.id, name, values });
    return { itemId: item.id, queued: false, boardName: board.name };
  },
});

export const repliesSetLabel = defineAction({
  name: "replies.setLabel",
  description: "Change how a received email is labelled (messageId: a reply's messageId from replies.list, or a received message's id). " +
    "The label is a teammate's from then on: the AI never changes it, and the reason the AI gave is cleared. Labels decide the Replies views: " +
    "hot, interested, question, not_now, referral and needs_look stay in Needs you.",
  input: z.object({ messageId: Id, label: z.enum(REPLY_LABELS) }),
  output: z.object({ label: z.enum(REPLY_LABELS) }),
  kind: "write",
  role: "member",
  async run(ctx, input) {
    const [row] = await ctx.tx.select({ id: emailMessages.id, direction: emailMessages.direction }).from(emailMessages)
      .where(and(ctx.own(emailMessages), eq(emailMessages.id, input.messageId)));
    if (!row) throw notFound("Email");
    if (row.direction !== "in") throw invalid("Only a received email has a label.");
    await ctx.tx.update(emailMessages).set({ label: input.label, labelReason: "", labelSource: "member", labelledAt: new Date() })
      .where(and(ctx.own(emailMessages), eq(emailMessages.id, row.id)));
    return { label: input.label };
  },
});
