import { and, desc, eq, gt, inArray, isNotNull, lte, max, ne, or, sql } from "drizzle-orm";
import { type Condition, CREATOR, isFieldCondition, REPLY_LABEL_FIELD, REPLY_LABELS, type ReplyLabel, type ReplyReading, replyLabelIs, summaryText } from "../automation-text.ts";
import type { Tx } from "../db/client.ts";
import { member } from "../db/schema/auth.ts";
import { automationRuns, automations, type JobPayload, jobs } from "../db/schema/automations.ts";
import { emailMessages } from "../db/schema/mail.ts";
import { notifications, type SummaryMeta } from "../db/schema/my-work.ts";
import { type OwnTx, ownTx } from "./own.ts";

/** A received email on an item, once the AI has read it: the event of an email_received rule. */
export const EMAIL_RECEIVED = "email.received";
export interface EmailReceivedEvent {
  boardId: string; itemId: string; /** The email_messages row id. */ messageId: string;
  from: { address: string; name: string }; subject: string; /** The mailbox's address. */ mailbox: string;
  reply: ReplyReading;
}

/** One run per rule and message. */
export const replyJobKey = (ruleId: string, messageRowId: string) => `${ruleId}:reply:${messageRowId}`;

/**
 * Queues the item's board's enabled email_received rules for one labelled message on an item, in the label job's
 * transaction. Returns how many jobs are new.
 */
export async function queueEmailReceived(
  tx: Tx, accountId: string,
  input: { boardId: string; itemId: string; messageRowId: string; from: { address: string; name: string }; subject: string; mailbox?: string; reply: ReplyReading },
): Promise<number> {
  const rules = await tx.select({ id: automations.id }).from(automations).where(and(
    ownTx(tx, accountId).own(automations), eq(automations.boardId, input.boardId), eq(automations.enabled, true),
    sql`${automations.trigger}->>'type' = 'email_received'`,
  ));
  if (rules.length === 0) return 0;
  const event: EmailReceivedEvent = {
    boardId: input.boardId, itemId: input.itemId, messageId: input.messageRowId, from: input.from, subject: input.subject,
    mailbox: input.mailbox ?? "", reply: input.reply,
  };
  const rows = await tx.insert(jobs).values(rules.map((r) => ({
    accountId,
    kind: "automation" as const,
    payload: { automationId: r.id, itemId: input.itemId, event: { type: EMAIL_RECEIVED, payload: { ...event } }, depth: 1, steps: [] } satisfies JobPayload,
    idempotencyKey: replyJobKey(r.id, input.messageRowId),
  }))).onConflictDoNothing().returning({ id: jobs.id });
  return rows.length;
}

/** True when the rule tests how the AI read the reply. */
export const hasReplyCondition = (conds: Condition[]): boolean => conds.some((c) => isFieldCondition(c) && c.field === REPLY_LABEL_FIELD);

/** A rule's reply.label conditions against how the AI read the reply. With one and no reading (mail the AI never read), false. */
export function replyConditionsMet(conds: Condition[], reply: ReplyReading | undefined): boolean {
  return conds.every((c) => {
    if (!isFieldCondition(c) || c.field !== REPLY_LABEL_FIELD) return true;
    if (!reply) return false;
    const is = replyLabelIs(reply.label, c.value ?? "");
    return c.op === "is_not" ? !is : is;
  });
}

/** "Reply from dana@acme.test: Re: Pricing", for an email_received rule's run history. */
export const replySummary = (from: string, subject: string) => `Reply from ${from}: ${subject || "(no subject)"}`;

const DAY_MS = 86_400_000;

/**
 * The replies summary for one rule: the board's conversations whose latest received message Tuesday stored after the rule's
 * last run that didn't fail (24 hours back when there is none) and up to `to`, counted by that message's label (none yet
 * counts as needs_look). Stored, not sent: a reply sent just before a run and picked up just after it is in the next
 * summary. Mail nobody read counts only when it was also sent in that time, so a history pull's old mail stays out. Writes one Inbox entry (kind summary, no item) for the person, unless they left the team. Returns whom
 * it told, or null when there were no replies.
 */
export async function writeReplySummary(
  { tx, own }: OwnTx, accountId: string,
  input: { ruleId: string; boardId: string; boardName: string; person: string; createdBy: string; to: Date },
): Promise<string[] | null> {
  const [last] = await tx.select({ at: max(automationRuns.startedAt) }).from(automationRuns)
    .where(and(own(automationRuns), eq(automationRuns.automationId, input.ruleId), ne(automationRuns.status, "failed"), sql`${automationRuns.startedAt} < ${input.to.toISOString()}::timestamptz`));
  const from = last?.at ?? new Date(input.to.getTime() - DAY_MS);
  // Each conversation (mailbox and thread) of the board, by its latest received message.
  const latest = tx.selectDistinctOn([emailMessages.mailboxAddress, emailMessages.threadKey], {
    label: emailMessages.label, reason: emailMessages.labelReason, sentAt: emailMessages.sentAt, storedAt: emailMessages.createdAt,
  }).from(emailMessages)
    .where(and(own(emailMessages), eq(emailMessages.boardId, input.boardId), eq(emailMessages.direction, "in")))
    .orderBy(emailMessages.mailboxAddress, emailMessages.threadKey, desc(emailMessages.sentAt), desc(emailMessages.createdAt), desc(emailMessages.id))
    .as("latest");
  const rows = await tx.select({ label: latest.label, reason: latest.reason, sentAt: latest.sentAt }).from(latest)
    .where(and(gt(latest.storedAt, from), lte(latest.storedAt, input.to), or(isNotNull(latest.label), gt(latest.sentAt, from))))
    .orderBy(desc(latest.sentAt));
  if (rows.length === 0) return null;
  const counts: Partial<Record<ReplyLabel, number>> = {};
  for (const r of rows) {
    const label: ReplyLabel = r.label && (REPLY_LABELS as readonly string[]).includes(r.label) ? r.label : "needs_look";
    counts[label] = (counts[label] ?? 0) + 1;
  }
  const reasons = rows.filter((r) => r.label === "not_interested").map((r) => r.reason);
  const userId = input.person === CREATOR ? input.createdBy : input.person;
  // member is Better Auth's table with no row-level security: filter by account explicitly.
  const [still] = await tx.select({ userId: member.userId }).from(member).where(and(eq(member.organizationId, accountId), inArray(member.userId, [userId])));
  if (!still) return [];
  const meta: SummaryMeta = { boardId: input.boardId, from: from.toISOString(), to: input.to.toISOString() };
  await tx.insert(notifications).values({
    accountId, userId, kind: "summary", itemId: null, actorId: null, summary: summaryText(input.boardName, counts, reasons), meta,
  });
  return [userId];
}
