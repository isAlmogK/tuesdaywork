import { randomUUID } from "node:crypto";
import { and, asc, count, desc, eq, gte, inArray, isNotNull, isNull } from "drizzle-orm";
import { z } from "zod";
import { REPLY_LABELS } from "../automation-text.ts";
import { files } from "../db/schema/docs.ts";
import { EMAIL_DIRECTIONS, EMAIL_STATUSES, type EmailMessageRow, emailMessages, mailboxBoards, mailboxes } from "../db/schema/mail.ts";
import { type AddressBook, itemAddressBook, normalizeAddress } from "../mailbox/match.ts";
import { enqueueSend } from "../mailbox/queue.ts";
import { DAILY_SEND_CAP, replySubject } from "../mailbox/send.ts";
import { MAX_BODY } from "../mailbox/store.ts";
import { defineAction } from "../runtime/define.ts";
import { invalid, notFound, rateLimited, unavailable } from "../runtime/errors.ts";
import type { ActionContext } from "../runtime/types.ts";
import { FileSchema, toFile } from "./files.ts";
import { loadItem } from "./items.ts";
import { loadMailbox, NO_MAIL_KEY } from "./mailboxes.ts";

const Id = z.uuid();
const DAY_MS = 86_400_000;

export const AddressSchema = z.object({ address: z.string(), name: z.string() });
/** label: how the AI (or a teammate) read a received message; null on sent mail and until it is read. */
export const EmailSchema = z.object({
  id: z.string(), threadKey: z.string(), direction: z.enum(EMAIL_DIRECTIONS), status: z.enum(EMAIL_STATUSES),
  from: AddressSchema, to: z.array(AddressSchema), cc: z.array(AddressSchema), subject: z.string(), body: z.string(), autoReply: z.boolean(),
  sentAt: z.string(), error: z.string().nullable(), sentBy: z.string().nullable(), mailboxId: z.string().nullable(), mailboxAddress: z.string(),
  contactItemId: z.string().nullable(), files: z.array(FileSchema), skippedAttachments: z.array(z.object({ name: z.string(), size: z.number() })),
  label: z.enum(REPLY_LABELS).nullable(), labelReason: z.string(),
});
export const ThreadSchema = z.object({
  threadKey: z.string(), subject: z.string(), mailboxId: z.string().nullable(), mailboxAddress: z.string(), canReply: z.boolean(), lastAt: z.string(),
  messages: z.array(EmailSchema),
});

type FileOut = z.infer<typeof FileSchema>;
const toEmail = (r: EmailMessageRow, attached: FileOut[]): z.infer<typeof EmailSchema> => ({
  id: r.id, threadKey: r.threadKey, direction: r.direction, status: r.status, from: { address: r.fromAddress, name: r.fromName }, to: r.to, cc: r.cc,
  subject: r.subject, body: r.bodyText, autoReply: r.autoReply, sentAt: r.sentAt.toISOString(), error: r.error, sentBy: r.sentBy,
  mailboxId: r.mailboxId, mailboxAddress: r.mailboxAddress, contactItemId: r.contactItemId, files: attached, skippedAttachments: r.skippedAttachments,
  label: r.label, labelReason: r.labelReason,
});

/** Emails live on the item; a subitem's id answers for its item. */
async function emailItem(ctx: ActionContext, itemId: string) {
  const item = await loadItem(ctx, itemId);
  return { itemId: item.parentId ?? item.id, boardId: item.boardId };
}

/** The mailbox may send: it is connected and active. */
async function sendingMailbox(ctx: ActionContext, mailboxId: string | null, address: string) {
  if (!mailboxId) throw invalid(`Connect ${address} to reply.`);
  const box = await loadMailbox(ctx, mailboxId);
  if (box.status !== "active") throw invalid(`${box.address} ${box.status === "paused" ? "is paused" : "needs attention"}. Open Settings → Email.`);
  return box;
}

/**
 * The mailbox's emails sent from Tuesday in the last 24 hours (sentBy is set only on those; mail the sync stored has
 * none). Queued and sent emails count; one that wasn't sent doesn't.
 */
async function checkDailyCap(ctx: ActionContext, mailboxId: string) {
  const [row] = await ctx.tx.select({ n: count() }).from(emailMessages).where(and(
    ctx.own(emailMessages), eq(emailMessages.mailboxId, mailboxId), isNotNull(emailMessages.sentBy),
    inArray(emailMessages.status, ["queued", "sent"]), gte(emailMessages.createdAt, new Date(Date.now() - DAY_MS)),
  ));
  if ((row?.n ?? 0) >= DAILY_SEND_CAP) throw rateLimited(`This mailbox has sent ${DAILY_SEND_CAP} emails from Tuesday today.`);
}

export const emailsList = defineAction({
  name: "emails.list",
  description: "The emails on an item, as threads (newest activity first, messages oldest first), with each message's attachments. Also the " +
    "active mailboxes that work with the item's board (the board's default mailbox first) and the addresses an email may go to: the Email values on " +
    "the item and its subitems. person is true for a subitem's address: write to a person when there is one, not to the item's general address. canReply is false when the thread's mailbox is disconnected, paused or needs attention.",
  input: z.object({ itemId: Id }),
  output: z.object({
    mailboxes: z.array(z.object({ id: z.string(), address: z.string(), name: z.string(), signature: z.string() })),
    addresses: z.array(AddressSchema.extend({ person: z.boolean() })), threads: z.array(ThreadSchema),
  }),
  kind: "read",
  role: "member",
  async run(ctx, input) {
    const { itemId, boardId } = await emailItem(ctx, input.itemId);
    const rows = await ctx.tx.select().from(emailMessages).where(and(ctx.own(emailMessages), eq(emailMessages.itemId, itemId)))
      .orderBy(asc(emailMessages.sentAt), asc(emailMessages.createdAt));

    const boxes = (await ctx.tx.select({ m: mailboxes }).from(mailboxes)
      .innerJoin(mailboxBoards, and(eq(mailboxBoards.mailboxId, mailboxes.id), eq(mailboxBoards.boardId, boardId), ctx.own(mailboxBoards)))
      .where(and(ctx.own(mailboxes), eq(mailboxes.status, "active")))
      .orderBy(desc(mailboxBoards.isDefault), asc(mailboxes.createdAt), asc(mailboxes.id))).map((r) => r.m);

    const book = await itemAddressBook(ctx, boardId, itemId);
    return {
      mailboxes: boxes.map((b) => ({ id: b.id, address: b.address, name: b.name, signature: b.signature })),
      addresses: [...book].map(([address, entry]) => ({ address, name: entry.name, person: entry.contactItemId !== null })),
      threads: await toThreads(ctx, rows),
    };
  },
});

/**
 * Messages (oldest first) as threads, newest activity first, each message with its attachments. canReply is false when
 * the thread's mailbox is disconnected, paused or needs attention.
 */
export async function toThreads(ctx: ActionContext, rows: EmailMessageRow[]): Promise<z.infer<typeof ThreadSchema>[]> {
  const attached = rows.length === 0 ? [] : await ctx.tx.select().from(files)
    .where(and(ctx.own(files), isNull(files.deletedAt), inArray(files.emailMessageId, rows.map((r) => r.id)))).orderBy(asc(files.createdAt));
  const byEmail = new Map<string, FileOut[]>();
  for (const f of attached) byEmail.set(f.emailMessageId!, [...(byEmail.get(f.emailMessageId!) ?? []), toFile(f)]);

  const threads = new Map<string, z.infer<typeof ThreadSchema>>();
  for (const r of rows) {
    const key = `${r.mailboxAddress} ${r.threadKey}`;
    const thread = threads.get(key) ?? {
      threadKey: r.threadKey, subject: r.subject, mailboxId: r.mailboxId, mailboxAddress: r.mailboxAddress, canReply: false, lastAt: r.sentAt.toISOString(), messages: [],
    };
    thread.messages.push(toEmail(r, byEmail.get(r.id) ?? []));
    thread.lastAt = r.sentAt.toISOString();
    thread.mailboxId = r.mailboxId;
    threads.set(key, thread);
  }
  // A thread's mailbox may feed another board now: it can still answer, as long as it is connected and active.
  const usable = new Set((await ctx.tx.select({ id: mailboxes.id }).from(mailboxes).where(and(ctx.own(mailboxes), eq(mailboxes.status, "active")))).map((b) => b.id));
  const list = [...threads.values()].map((t) => ({ ...t, canReply: t.mailboxId !== null && usable.has(t.mailboxId) }));
  list.sort((x, y) => y.lastAt.localeCompare(x.lastAt));
  return list;
}

export const emailsSend = defineAction({
  name: "emails.send",
  description: "Send an email to a lead from an item, through a connected mailbox. To reply, pass replyToMessageId (a message id from emails.list " +
    "or replies.get): it goes out from that thread's mailbox, in the thread. A reply in a conversation with no item (replies.list) leaves out itemId " +
    "and may go only to the people in the conversation. To start a new email, pass itemId, mailboxId and subject. Every recipient must be an " +
    "address on the item, on its subitems or already in the thread. The mailbox's signature and the quoted original are added when it is sent. " +
    "The email leaves Tuesday and can't be taken back. Ask the user to confirm first.",
  input: z.object({
    itemId: Id.optional(), to: z.array(z.email()).min(1).max(20), cc: z.array(z.email()).max(20).default([]), body: z.string().trim().min(1).max(MAX_BODY),
    replyToMessageId: Id.optional(), mailboxId: Id.optional(), subject: z.string().trim().min(1).max(300).optional(),
  }),
  output: EmailSchema,
  kind: "destructive",
  role: "member",
  async run(ctx, input) {
    if (!ctx.mailboxes) throw unavailable(NO_MAIL_KEY);
    const given = input.itemId ? await emailItem(ctx, input.itemId) : null;
    let original: EmailMessageRow | null = null;
    if (input.replyToMessageId) {
      const [row] = await ctx.tx.select().from(emailMessages)
        .where(and(ctx.own(emailMessages), eq(emailMessages.id, input.replyToMessageId), given ? eq(emailMessages.itemId, given.itemId) : undefined));
      if (!row) throw notFound("Email");
      original = row;
    } else if (!given) {
      throw invalid("A new email needs an item.");
    } else if (!input.mailboxId || !input.subject) {
      throw invalid("A new email needs a mailbox and a subject.");
    }
    // A reply without itemId goes on the original's item, or, for a conversation kept with no item, on none.
    const onItem = given ?? (original?.itemId ? await emailItem(ctx, original.itemId) : null);
    const itemId = onItem?.itemId ?? null;
    const boardId = onItem?.boardId ?? original!.boardId;
    const box = original ? await sendingMailbox(ctx, original.mailboxId, original.mailboxAddress) : await sendingMailbox(ctx, input.mailboxId!, "");
    if (!original) {
      const [link] = await ctx.tx.select({ id: mailboxBoards.mailboxId }).from(mailboxBoards)
        .where(and(ctx.own(mailboxBoards), eq(mailboxBoards.mailboxId, box.id), eq(mailboxBoards.boardId, boardId)));
      if (!link) throw invalid("That mailbox isn't connected to this item's board.", { field: "mailboxId" });
    }

    const book: AddressBook = itemId ? await itemAddressBook(ctx, boardId, itemId) : new Map();
    const allowed = new Set(book.keys());
    // With no item, the names people gave in the conversation.
    const threadNames = new Map<string, string>();
    if (original) {
      const thread = await ctx.tx.select({ from: emailMessages.fromAddress, fromName: emailMessages.fromName, to: emailMessages.to, cc: emailMessages.cc }).from(emailMessages)
        .where(and(ctx.own(emailMessages), eq(emailMessages.mailboxAddress, original.mailboxAddress), eq(emailMessages.threadKey, original.threadKey)));
      for (const m of thread) {
        for (const a of [{ address: m.from, name: m.fromName }, ...m.to, ...m.cc]) {
          const address = normalizeAddress(a.address);
          allowed.add(address);
          if (a.name && !threadNames.has(address)) threadNames.set(address, a.name);
        }
      }
    }
    const to = [...new Set(input.to.map(normalizeAddress))];
    const cc = [...new Set(input.cc.map(normalizeAddress))].filter((a) => !to.includes(a));
    const stranger = [...to, ...cc].find((a) => !allowed.has(a));
    if (stranger) {
      const field = to.includes(stranger) ? "to" : "cc";
      throw invalid(itemId ? `${stranger} isn't on this item. Add it to the item first.` : `${stranger} isn't in this conversation.`, { field });
    }
    await checkDailyCap(ctx, box.id);

    const named = (address: string) => ({ address, name: book.get(address)?.name ?? (itemId ? "" : threadNames.get(address) ?? "") });
    const [row] = await ctx.tx.insert(emailMessages).values({
      accountId: ctx.accountId, mailboxId: box.id, mailboxAddress: box.address, itemId, boardId, contactItemId: book.get(to[0]!)?.contactItemId ?? null,
      // A new thread has no Google thread id until the sync meets Google's copy of this message.
      threadKey: original ? original.threadKey : `local:${randomUUID()}`,
      messageId: `<${randomUUID()}@${box.address.split("@")[1]}>`,
      inReplyTo: original?.messageId ?? null, references: original ? [...original.references, original.messageId] : [],
      direction: "out", fromAddress: box.address, fromName: box.name, to: to.map(named), cc: cc.map(named),
      subject: original ? replySubject(original.subject) : input.subject!,
      // The typed body. The job adds the signature and the quoted original when it sends.
      bodyText: input.body, sentAt: new Date(), status: "queued", sentBy: ctx.actor.userId,
    }).returning();
    ctx.emit("mailbox.queued", { jobs: await enqueueSend(ctx.tx, ctx.accountId, row!.id) });
    return toEmail(row!, []);
  },
});

export const emailsRetry = defineAction({
  name: "emails.retry",
  description: "Try again to send an email that wasn't sent (status failed). It goes out unchanged, from the same mailbox.",
  input: z.object({ messageId: Id }),
  output: EmailSchema,
  kind: "write",
  role: "member",
  async run(ctx, input) {
    if (!ctx.mailboxes) throw unavailable(NO_MAIL_KEY);
    const [msg] = await ctx.tx.select().from(emailMessages).where(and(ctx.own(emailMessages), eq(emailMessages.id, input.messageId)));
    if (!msg) throw notFound("Email");
    if (msg.status !== "failed") throw invalid("Only an email that wasn't sent can be retried.");
    const box = await sendingMailbox(ctx, msg.mailboxId, msg.mailboxAddress);
    await checkDailyCap(ctx, box.id);
    const [row] = await ctx.tx.update(emailMessages).set({ status: "queued", error: null, sentAt: new Date() })
      .where(and(ctx.own(emailMessages), eq(emailMessages.id, msg.id))).returning();
    ctx.emit("mailbox.queued", { jobs: await enqueueSend(ctx.tx, ctx.accountId, msg.id) });
    return toEmail(row!, []);
  },
});
