import { randomUUID } from "node:crypto";
import { and, desc, eq, inArray, isNull } from "drizzle-orm";
import { cleanFileName } from "../actions/files.ts";
import type { OwnTx } from "../automations/own.ts";
import { member } from "../db/schema/auth.ts";
import { files } from "../db/schema/docs.ts";
import { emailMessages, type MailboxRow, mailboxes } from "../db/schema/mail.ts";
import { notifications } from "../db/schema/my-work.ts";
import { activity, boards, columns, items } from "../db/schema/work.ts";
import type { RunDeps } from "../runtime/run.ts";
import { fileKey, type FileStorage } from "../storage/storage.ts";
import { normalizeAddress, type Owner } from "./match.ts";
import type { MailFull } from "./types.ts";

const MAX_SUMMARY = 500;
const clip = (s: string) => (s.length > MAX_SUMMARY ? `${s.slice(0, MAX_SUMMARY - 1)}…` : s);
/** A stored or typed body is at most this many characters; a longer received body is cut here. */
export const MAX_BODY = 50_000;

/** Tells each person's open My Work and Inbox to refresh, the way the automation runner does after a notify step. */
export async function tellMyWork(bus: RunDeps["bus"], accountId: string, userIds: string[]): Promise<void> {
  for (const userId of userIds) await bus.emit({ type: "my_work.changed", accountId, actor: { userId, role: "member", via: "email" }, payload: { myWorkUserId: userId } });
}

/**
 * quiet: a history pull. It stores the message and its files, and writes no activity.
 * owner null: a reply kept without an item, on boardId (the mailbox's board for new people). It is always quiet and gets
 * no files: its attachments are listed in skipped_attachments.
 */
export interface StoreInput { mailbox: MailboxRow; mail: MailFull; direction: "in" | "out"; owner: Owner | null; boardId: string; other: string; quiet: boolean }

/**
 * Stores one message on its item, with the item's board, or with no item on boardId. Returns null when this mailbox
 * already holds the Message-ID (a run that repeats, or Google's own copy of a message sent from Tuesday) or the item no
 * longer exists, and otherwise the new row's id. It writes no Inbox entry: the label job does, for received mail the
 * caller queued it for (enqueueLabel in label.ts).
 */
export async function storeMessage(ctx: OwnTx, storage: FileStorage | undefined, input: StoreInput): Promise<{ id: string } | null> {
  const { tx, accountId, own } = ctx;
  const { mailbox, mail, direction, owner } = input;
  const [item] = owner
    ? await tx.select({ boardId: items.boardId, values: items.values, workspaceId: boards.workspaceId })
      .from(items).innerJoin(boards, eq(boards.id, items.boardId))
      .where(and(own(items), own(boards), eq(items.id, owner.itemId)))
    : [];
  // The item is gone for good (not just in the trash): there is nothing to store the message on.
  if (owner && !item) return null;
  const [row] = await tx.insert(emailMessages).values({
    accountId, mailboxId: mailbox.id, mailboxAddress: mailbox.address, itemId: owner?.itemId ?? null, boardId: item?.boardId ?? input.boardId,
    contactItemId: owner?.contactItemId ?? null,
    threadKey: mail.threadId, messageId: mail.messageId, inReplyTo: mail.inReplyTo, references: mail.references, direction,
    fromAddress: mail.from ? normalizeAddress(mail.from.address) : "", fromName: mail.from?.name ?? "",
    to: mail.to, cc: mail.cc, subject: mail.subject, bodyText: mail.text.slice(0, MAX_BODY), autoReply: mail.autoReply,
    skippedAttachments: mail.attachments.filter((a) => !owner || !a.content).map((a) => ({ name: a.name, size: a.size })),
    sentAt: new Date(mail.date), status: direction === "in" ? "received" : "sent",
  }).onConflictDoNothing({ target: [emailMessages.accountId, emailMessages.mailboxAddress, emailMessages.messageId] })
    .returning({ id: emailMessages.id });
  if (!row) return null;
  if (!owner || !item) return { id: row.id };

  if (storage) {
    for (const a of mail.attachments) {
      if (!a.content) continue;
      const fileId = randomUUID();
      await storage.put(fileKey(fileId), a.content, a.size);
      await tx.insert(files).values({
        id: fileId, accountId, workspaceId: item.workspaceId, itemId: owner.itemId, emailMessageId: row.id,
        name: cleanFileName(a.name || "attachment"), mime: a.mime || "application/octet-stream", size: a.size, storageKey: fileKey(fileId),
      });
    }
  }
  if (input.quiet) return { id: row.id };

  await tx.insert(activity).values({
    accountId, actorId: null, via: "email", action: direction === "in" ? "email.received" : "email.sent", targetType: "item",
    targetId: owner.itemId, after: { subject: mail.subject, address: input.other, mailbox: mailbox.address, emailId: row.id },
  });
  return { id: row.id };
}

/**
 * Who hears about a reply on an item: the people in the item's People columns; with nobody there, the admin who
 * connected the mailbox. The label job (label.ts) writes the Inbox entry once it knows the label.
 */
export async function replyRecipients({ tx, own }: OwnTx, itemId: string, connectedBy: string | null): Promise<string[]> {
  const [item] = await tx.select({ boardId: items.boardId, values: items.values }).from(items).where(and(own(items), eq(items.id, itemId)));
  if (!item) return [];
  const peopleColumns = await tx.select({ id: columns.id }).from(columns)
    .where(and(own(columns), eq(columns.boardId, item.boardId), eq(columns.scope, "item"), eq(columns.type, "people")));
  const recipients = [...new Set(peopleColumns.flatMap((c) => {
    const v = item.values[c.id];
    return Array.isArray(v) ? v.filter((x): x is string => typeof x === "string") : [];
  }))];
  return recipients.length === 0 && connectedBy ? [connectedBy] : recipients;
}

/**
 * Moves this mailbox's kept messages onto an item that now has the address: every kept message of a thread that has a
 * message from the address gets the item, its contact and its board. Quiet, like the history pull it runs in. Other
 * senders' kept threads stay. Returns how many messages moved.
 */
export async function attachKept(ctx: OwnTx, mailboxId: string, address: string, owner: Owner & { boardId: string }): Promise<number> {
  const { tx, own } = ctx;
  const kept = and(own(emailMessages), eq(emailMessages.mailboxId, mailboxId), isNull(emailMessages.itemId));
  const threads = await tx.selectDistinct({ threadKey: emailMessages.threadKey }).from(emailMessages)
    .where(and(kept, eq(emailMessages.fromAddress, normalizeAddress(address))));
  if (threads.length === 0) return 0;
  const moved = await tx.update(emailMessages).set({ itemId: owner.itemId, contactItemId: owner.contactItemId, boardId: owner.boardId })
    .where(and(kept, inArray(emailMessages.threadKey, threads.map((t) => t.threadKey)))).returning({ id: emailMessages.id });
  return moved.length;
}

/**
 * Inbox rows of kind "email" for the recipients still on the team. email_state stays null, so the notification
 * email job never emails about an email.
 */
export async function writeEmailNotifications({ tx, accountId }: OwnTx, input: { itemId: string; recipients: string[]; summary: string }): Promise<string[]> {
  const wanted = [...new Set(input.recipients)];
  if (wanted.length === 0) return [];
  // member is Better Auth's table with no row-level security: filter by account explicitly.
  const rows = await tx.select({ userId: member.userId }).from(member)
    .where(and(eq(member.organizationId, accountId), inArray(member.userId, wanted)));
  const userIds = rows.map((r) => r.userId);
  if (userIds.length === 0) return [];
  await tx.insert(notifications).values(userIds.map((userId) => ({
    accountId, userId, kind: "email" as const, itemId: input.itemId, actorId: null, summary: clip(input.summary),
  })));
  return userIds;
}

/**
 * Google refused the sign-in: the mailbox stops until an admin saves a new app password. Only the change from
 * active writes the Inbox row, so the admin gets one. Every Inbox row opens an item, so the row goes on the item of
 * the mailbox's latest email; a mailbox with no emails yet shows the problem in Settings → Email only.
 */
export async function markNeedsAttention(ctx: OwnTx, mailbox: Pick<MailboxRow, "id" | "address" | "connectedBy">, reason: string): Promise<string[]> {
  const { tx, own } = ctx;
  const changed = await tx.update(mailboxes).set({ status: "needs_attention", lastError: reason })
    .where(and(own(mailboxes), eq(mailboxes.id, mailbox.id), eq(mailboxes.status, "active"))).returning({ id: mailboxes.id });
  if (changed.length === 0 || !mailbox.connectedBy) return [];
  const [latest] = await tx.select({ itemId: items.id }).from(emailMessages)
    .innerJoin(items, eq(items.id, emailMessages.itemId))
    .where(and(own(emailMessages), own(items), eq(emailMessages.mailboxId, mailbox.id), isNull(items.deletedAt)))
    .orderBy(desc(emailMessages.sentAt)).limit(1);
  if (!latest) return [];
  return writeEmailNotifications(ctx, {
    itemId: latest.itemId, recipients: [mailbox.connectedBy],
    summary: `${mailbox.address} needs attention: ${reason.replace(/\.$/, "")}. Open Settings → Email.`,
  });
}
