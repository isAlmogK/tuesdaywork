import { and, eq } from "drizzle-orm";
import { decryptSecret } from "../ai/crypto.ts";
import { ownTx } from "../automations/own.ts";
import type { Tx } from "../db/client.ts";
import { emailMessages, mailboxes } from "../db/schema/mail.ts";
import { activity } from "../db/schema/work.ts";
import type { RunDeps } from "../runtime/run.ts";
import { withAccount } from "../runtime/tenant.ts";
import { markNeedsAttention, tellMyWork } from "./store.ts";
import { type MailboxRuntime, MailboxRefused } from "./types.ts";

/** Messages a mailbox may send from Tuesday in any 24 hours. */
export const DAILY_SEND_CAP = 100;

export const replySubject = (subject: string) => (/^re:/i.test(subject.trim()) ? subject : `Re: ${subject}`);

/** What leaves: the typed body, then the mailbox's signature, then the message it answers, quoted. */
export function composeBody(body: string, signature: string, original: { fromName: string; fromAddress: string; sentAt: Date; bodyText: string } | null): string {
  const parts = [body.trimEnd()];
  if (signature.trim()) parts.push(signature.trim());
  if (original) {
    const who = original.fromName ? `${original.fromName} <${original.fromAddress}>` : original.fromAddress;
    const quoted = original.bodyText.split("\n").map((line) => (line ? `> ${line}` : ">")).join("\n");
    parts.push(`On ${original.sentAt.toISOString().slice(0, 10)}, ${who} wrote:\n${quoted}`);
  }
  return parts.join("\n\n");
}

/** Marks a queued email as not sent. An email that already left, or was already marked, is left alone. */
export async function failQueuedEmail(tx: Tx, accountId: string, messageId: string, reason: string): Promise<void> {
  await tx.update(emailMessages).set({ status: "failed", error: reason })
    .where(and(ownTx(tx, accountId).own(emailMessages), eq(emailMessages.id, messageId), eq(emailMessages.status, "queued")));
}

/**
 * Sends one queued email. A refused sign-in fails the email and flags the mailbox, with no retry. Anything else that
 * goes wrong throws, and the runner retries after 1, 5 and 30 minutes, then marks the email not sent.
 * Known limit: a crash between Google accepting the message and the status update sends it again on the retry.
 */
export async function runSend(deps: RunDeps, rt: MailboxRuntime, accountId: string, messageId: string, now: Date): Promise<void> {
  const loaded = await withAccount(deps.db, accountId, async (tx) => {
    const { own } = ownTx(tx, accountId);
    const [msg] = await tx.select().from(emailMessages).where(and(own(emailMessages), eq(emailMessages.id, messageId)));
    if (!msg || msg.status !== "queued") return null;
    const [box] = msg.mailboxId ? await tx.select().from(mailboxes).where(and(own(mailboxes), eq(mailboxes.id, msg.mailboxId))) : [];
    const [original] = msg.inReplyTo
      ? await tx.select().from(emailMessages).where(and(own(emailMessages), eq(emailMessages.mailboxAddress, msg.mailboxAddress), eq(emailMessages.messageId, msg.inReplyTo)))
      : [];
    return { msg, box: box ?? null, original: original ?? null };
  });
  if (!loaded) return;
  const { msg, box, original } = loaded;
  if (!box || box.status !== "active") {
    const reason = box ? `${box.address} ${box.status === "paused" ? "is paused" : "needs attention"}. Open Settings → Email.` : `${msg.mailboxAddress} was disconnected.`;
    await withAccount(deps.db, accountId, (tx) => failQueuedEmail(tx, accountId, msg.id, reason));
    return;
  }
  try {
    await rt.api.send({ address: box.address, password: decryptSecret(box.secret, rt.secret) }, {
      from: { address: box.address, name: box.name }, to: msg.to.map((a) => a.address), cc: msg.cc.map((a) => a.address), subject: msg.subject,
      text: composeBody(msg.bodyText, box.signature, original), messageId: msg.messageId, inReplyTo: msg.inReplyTo, references: msg.references,
    });
  } catch (err) {
    if (!(err instanceof MailboxRefused)) throw err;
    const notified = await withAccount(deps.db, accountId, async (tx) => {
      await failQueuedEmail(tx, accountId, msg.id, `Google refused the sign-in: ${err.reason}`);
      return markNeedsAttention(ownTx(tx, accountId), box, err.reason);
    });
    await tellMyWork(deps.bus, accountId, notified);
    return;
  }
  await withAccount(deps.db, accountId, async (tx) => {
    const { own } = ownTx(tx, accountId);
    await tx.update(emailMessages).set({ status: "sent", sentAt: now, error: null }).where(and(own(emailMessages), eq(emailMessages.id, msg.id)));
    // A reply with no item has no item Timeline to show it on.
    if (msg.itemId === null) return;
    await tx.insert(activity).values({
      accountId, actorId: msg.sentBy, via: "email", action: "email.sent", targetType: "item", targetId: msg.itemId,
      after: { subject: msg.subject, address: msg.to[0]?.address ?? "", mailbox: box.address, emailId: msg.id },
    });
  });
}
