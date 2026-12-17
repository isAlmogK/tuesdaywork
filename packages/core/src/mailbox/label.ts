import { and, count, desc, eq, gte, isNull, lte } from "drizzle-orm";
import type { AiClient } from "../ai/client.ts";
import { AI_REPLY_LABELS, ReplyLabelAnswer, replyLabelPrompt } from "../ai/prompts.ts";
import { aiClientFor, tryAi } from "../ai/runtime.ts";
import { REPLY_LABEL_NAMES, type ReplyLabel } from "../automation-text.ts";
import { ownTx, type OwnTx } from "../automations/own.ts";
import { queueEmailReceived } from "../automations/reply.ts";
import type { Tx } from "../db/client.ts";
import { jobs, type MailboxJobPayload } from "../db/schema/automations.ts";
import { type EmailMessageRow, emailMessages, type LabelSource, mailboxes } from "../db/schema/mail.ts";
import { quotedTextRemoved } from "../email-text.ts";
import { mailStartsRules } from "../plans/lock.ts";
import { TuesdayError } from "../runtime/errors.ts";
import type { RunDeps } from "../runtime/run.ts";
import { withAccount } from "../runtime/tenant.ts";
import { replyRecipients, tellMyWork, writeEmailNotifications } from "./store.ts";
import { loadUnknownRules, queueUnknownSender, unknownSender } from "./unknown.ts";

/** The reply text the AI reads, quoted text left out. */
export const REPLY_TEXT_LIMIT = 4000;
/** The answered message adds its subject and this much of its start. */
export const ANSWERED_TEXT_LIMIT = 1000;
const SUBJECT_LIMIT = 300;
export const REASON_LIMIT = 140;
/** AI calls a reply at most; then it needs a look. */
export const LABEL_ATTEMPTS = 3;
/** AI reads a team in any 24 hours. */
export const DAILY_AI_READS = 500;
/** Haiku thinks by default, and thinking counts toward this (and is paid for), so 300 could end before the answer. */
const LABEL_MAX_TOKENS = 2000;
const DAY_MS = 86_400_000;

export const NO_AI_KEY = "No AI key is set.";
export const AI_READING_OFF = "AI reading is off for this mailbox.";
export const AI_COULD_NOT_READ = "The AI could not read this reply.";
export const AI_READS_USED_UP = "Today's 500 AI reads are used up.";
export const AUTOMATIC_REPLY = "Automatic reply.";

export interface ReplyReading { label: ReplyLabel; reason: string; followUpOn: string | null }
interface Outcome extends ReplyReading { source: LabelSource }

/** What the AI reads of a reply: what was written, the quoted email under it and the signature left out, cut to 4,000. */
export const replyText = (body: string): string => quotedTextRemoved(body).slice(0, REPLY_TEXT_LIMIT);

const ISO_DAY = /^\d{4}-\d{2}-\d{2}$/;
const isDay = (s: string) => ISO_DAY.test(s) && !Number.isNaN(Date.parse(`${s}T00:00:00Z`)) && new Date(`${s}T00:00:00Z`).toISOString().startsWith(s);

/**
 * One AI call. The answer is one of the nine labels the AI may choose (never needs_look or auto_reply), a reason cut to
 * 140 characters and a follow-up day or null. Throws when the call fails or the answer is not one of those.
 */
export async function readReply(client: AiClient, input: { subject: string; text: string; answered: { subject: string; text: string } | null; today: string }): Promise<ReplyReading> {
  const { system, prompt } = replyLabelPrompt({
    today: input.today,
    subject: input.subject.slice(0, SUBJECT_LIMIT),
    text: replyText(input.text),
    answered: input.answered
      ? { subject: input.answered.subject.slice(0, SUBJECT_LIMIT), text: quotedTextRemoved(input.answered.text).slice(0, ANSWERED_TEXT_LIMIT) }
      : null,
  });
  const answer = await client.json({ system, prompt, schema: ReplyLabelAnswer, maxTokens: LABEL_MAX_TOKENS });
  if (!(AI_REPLY_LABELS as readonly string[]).includes(answer.label)) throw new TuesdayError("ai_failed", "The AI answered with an unknown label");
  const followUp = answer.followUpOn?.trim() || null;
  if (followUp !== null && !isDay(followUp)) throw new TuesdayError("ai_failed", "The AI's follow-up date is not a date");
  return { label: answer.label, reason: answer.reason.replace(/\s+/g, " ").trim().slice(0, REASON_LIMIT), followUpOn: followUp };
}

/** Queues the label job for a received message, once a message. Runs in the transaction that stores it. Returns how many jobs are new. */
export async function enqueueLabel(tx: Tx, accountId: string, messageId: string): Promise<number> {
  const payload: MailboxJobPayload = { mailbox: "label", messageId };
  const rows = await tx.insert(jobs).values({ accountId, kind: "mailbox_label", payload, idempotencyKey: `mailbox_label:${messageId}` })
    .onConflictDoNothing().returning({ id: jobs.id });
  return rows.length;
}

/** The mailbox's message this reply answers: the one its In-Reply-To names, else the mailbox's latest earlier message of the thread. */
async function answeredMessage({ tx, own }: OwnTx, msg: EmailMessageRow): Promise<EmailMessageRow | null> {
  const ours = and(own(emailMessages), eq(emailMessages.mailboxAddress, msg.mailboxAddress), eq(emailMessages.direction, "out"));
  if (msg.inReplyTo) {
    const [named] = await tx.select().from(emailMessages).where(and(ours, eq(emailMessages.messageId, msg.inReplyTo)));
    if (named) return named;
  }
  const [earlier] = await tx.select().from(emailMessages)
    .where(and(ours, eq(emailMessages.threadKey, msg.threadKey), lte(emailMessages.sentAt, msg.sentAt)))
    .orderBy(desc(emailMessages.sentAt), desc(emailMessages.createdAt)).limit(1);
  return earlier ?? null;
}

const needsLook = (reason: string): Outcome => ({ label: "needs_look", reason, followUpOn: null, source: "none" });

/**
 * Labels one received message, and then queues the board's email_received rules and writes its Inbox entry (a reply on an
 * item) or queues the board's email rules (a reply kept without an item). It always ends with a label: auto_reply from the headers without a call; needs_look with
 * a fixed reason when the mailbox's switch is off, there is no AI runtime or team key, the team's 500 reads are used up or
 * three calls fail; else the AI's answer. A message that already has a label (a teammate's, or an earlier run's) is left alone.
 */
export async function runLabel(deps: RunDeps, accountId: string, messageId: string, now: Date): Promise<void> {
  const ready = await withAccount(deps.db, accountId, async (tx): Promise<{ outcome: Outcome } | { client: AiClient; msg: EmailMessageRow; answered: EmailMessageRow | null } | null> => {
    const ctx = ownTx(tx, accountId);
    const [msg] = await tx.select().from(emailMessages).where(and(ctx.own(emailMessages), eq(emailMessages.id, messageId)));
    if (!msg || msg.direction !== "in" || msg.label !== null) return null;
    if (msg.autoReply) return { outcome: { label: "auto_reply", reason: AUTOMATIC_REPLY, followUpOn: null, source: "header" } };
    const [box] = msg.mailboxId ? await tx.select({ readWithAi: mailboxes.readWithAi }).from(mailboxes).where(and(ctx.own(mailboxes), eq(mailboxes.id, msg.mailboxId))) : [];
    // A disconnected mailbox reads nothing more.
    if (!box?.readWithAi) return { outcome: needsLook(AI_READING_OFF) };
    const client = await aiClientFor({ ...ctx, ai: deps.ai });
    if (!client) return { outcome: needsLook(NO_AI_KEY) };
    const [read] = await tx.select({ n: count() }).from(emailMessages).where(and(
      ctx.own(emailMessages), eq(emailMessages.labelSource, "ai"), gte(emailMessages.labelledAt, new Date(now.getTime() - DAY_MS)),
    ));
    if ((read?.n ?? 0) >= DAILY_AI_READS) return { outcome: needsLook(AI_READS_USED_UP) };
    return { client, msg, answered: await answeredMessage(ctx, msg) };
  });
  if (!ready) return;

  let outcome: Outcome;
  if ("outcome" in ready) {
    outcome = ready.outcome;
  } else {
    // The calls run outside any transaction: each may take up to 10 seconds.
    const { client, msg, answered } = ready;
    let reading: ReplyReading | null = null;
    for (let i = 0; i < LABEL_ATTEMPTS && !reading; i++) {
      reading = await tryAi(() => readReply(client, {
        subject: msg.subject, text: msg.bodyText, answered: answered ? { subject: answered.subject, text: answered.bodyText } : null,
        today: now.toISOString().slice(0, 10),
      }));
    }
    outcome = reading ? { ...reading, source: "ai" } : needsLook(AI_COULD_NOT_READ);
  }

  const notified = await withAccount(deps.db, accountId, async (tx) => {
    const ctx = ownTx(tx, accountId);
    // Only a message nobody labelled meanwhile: a teammate's label stays, and a second run does nothing.
    const [row] = await tx.update(emailMessages).set({
      label: outcome.label, labelReason: outcome.reason, labelSource: outcome.source, labelledAt: now, followUpOn: outcome.followUpOn,
    }).where(and(ctx.own(emailMessages), eq(emailMessages.id, messageId), isNull(emailMessages.label))).returning();
    if (!row) return [];
    const [box] = row.mailboxId
      ? await tx.select({ address: mailboxes.address, connectedBy: mailboxes.connectedBy }).from(mailboxes).where(and(ctx.own(mailboxes), eq(mailboxes.id, row.mailboxId)))
      : [];
    // Mail that arrived while the team's plan had ended is labelled and noted, but starts no rules (src/plans/lock.ts).
    const startsRules = await mailStartsRules(tx, accountId, row.sentAt, deps.plans);
    if (row.itemId) {
      // The item's board's "When a reply arrives on an item" rules, whatever the label: their conditions decide.
      if (startsRules) await queueEmailReceived(tx, accountId, {
        boardId: row.boardId, itemId: row.itemId, messageRowId: row.id, from: { address: row.fromAddress, name: row.fromName }, subject: row.subject,
        mailbox: row.mailboxAddress, reply: { label: outcome.label, reason: outcome.reason, followUp: outcome.followUpOn },
      });
      if (outcome.label === "auto_reply" || outcome.label === "out_of_office") return [];
      const who = row.fromName.trim() || row.fromAddress;
      const name = REPLY_LABEL_NAMES[outcome.label];
      return writeEmailNotifications(ctx, {
        itemId: row.itemId, recipients: await replyRecipients(ctx, row.itemId, box?.connectedBy ?? null),
        summary: outcome.reason ? `${name} · ${who}: ${outcome.reason}` : `${name} · ${who} replied: ${row.subject}`,
      });
    }
    // A reply kept without an item: the board's email rules decide, with the label, whether the sender becomes an item.
    if (!box || !row.mailboxId) return [];
    const rules = await loadUnknownRules(ctx, row.boardId);
    const sender = unknownSender({ from: { address: row.fromAddress, name: row.fromName } }, rules);
    if (sender && rules.ruleIds.length > 0 && startsRules) {
      await queueUnknownSender(tx, accountId, rules.ruleIds, {
        boardId: row.boardId, mailboxId: row.mailboxId, mailbox: box.address, messageId: row.messageId, threadId: row.threadKey, uid: 0,
        from: sender, subject: row.subject, date: row.sentAt.toISOString(),
        reply: { label: outcome.label, reason: outcome.reason, followUp: outcome.followUpOn },
      });
    }
    return [];
  });
  await tellMyWork(deps.bus, accountId, notified);
}
