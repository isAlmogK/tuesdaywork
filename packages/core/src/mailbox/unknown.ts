import { randomUUID } from "node:crypto";
import { and, eq, sql } from "drizzle-orm";
import type { OwnTx } from "../automations/own.ts";
import type { Tx } from "../db/client.ts";
import type { ReplyLabel } from "../automation-text.ts";
import { automations, type JobPayload, jobs } from "../db/schema/automations.ts";
import { mailboxes } from "../db/schema/mail.ts";
import { normalizeAddress } from "./match.ts";
import type { MailEnvelope } from "./types.ts";

/**
 * A received message whose sender is on no item of the mailbox's boards. A reply kept without an item starts the rules
 * from the label job, with reply; other mail starts them from the mailbox check, without it, and is not stored.
 */
export const UNKNOWN_SENDER = "email.unknown_sender";
export interface UnknownSenderEvent {
  boardId: string; mailboxId: string; /** The mailbox's address. */ mailbox: string;
  messageId: string; threadId: string; uid: number; from: { address: string; name: string }; subject: string; date: string;
  /** How the team's AI read the kept reply (followUp: an ISO day or null). */
  reply?: { label: ReplyLabel; reason: string; followUp: string | null };
}

/**
 * The board's enabled email rules, and the addresses that never start one and are never kept without an item: the team's
 * own mailboxes.
 */
export interface UnknownRules { ruleIds: string[]; ownAddresses: Set<string> }

export async function loadUnknownRules({ tx, own }: OwnTx, boardId: string): Promise<UnknownRules> {
  const rules = await tx.select({ id: automations.id }).from(automations)
    .where(and(own(automations), eq(automations.boardId, boardId), eq(automations.enabled, true), sql`${automations.trigger}->>'type' = 'email_from_unknown'`));
  const boxes = await tx.select({ address: mailboxes.address }).from(mailboxes).where(own(mailboxes));
  return { ruleIds: rules.map((r) => r.id), ownAddresses: new Set(boxes.map((b) => normalizeAddress(b.address))) };
}

const SYSTEM_SENDER = /^(mailer-daemon|postmaster)@/;

/**
 * The sender, or null when this mail never starts a rule and is never kept without an item: no address, a bounce, or one
 * of the team's own mailboxes.
 */
export function unknownSender(env: Pick<MailEnvelope, "from">, rules: Pick<UnknownRules, "ownAddresses">): { address: string; name: string } | null {
  const address = env.from ? normalizeAddress(env.from.address) : "";
  if (!address.includes("@") || SYSTEM_SENDER.test(address) || rules.ownAddresses.has(address)) return null;
  return { address, name: env.from?.name?.trim() ?? "" };
}

/** One run per rule and message, however often the message is seen (a rebuilt folder, the 30-day catch-up). */
export const mailJobKey = (ruleId: string, messageId: string) => `${ruleId}:mail:${messageId}`;

/**
 * Queues the rules for one message. Returns how many jobs are new. force (Add as lead): the rule already ran for the
 * message when it arrived, so a forced job gets a key of its own, one per request; the caller keeps it to one at a time.
 */
export async function queueUnknownSender(tx: Tx, accountId: string, ruleIds: string[], event: UnknownSenderEvent, opts: { force?: boolean } = {}): Promise<number> {
  if (ruleIds.length === 0) return 0;
  const rows = await tx.insert(jobs).values(ruleIds.map((ruleId) => ({
    accountId,
    kind: "automation" as const,
    payload: {
      automationId: ruleId, itemId: null, event: { type: UNKNOWN_SENDER, payload: { ...event } }, depth: 1, steps: [], ...(opts.force ? { force: true } : {}),
    } satisfies JobPayload,
    idempotencyKey: opts.force ? `${mailJobKey(ruleId, event.messageId)}:lead:${randomUUID()}` : mailJobKey(ruleId, event.messageId),
  }))).onConflictDoNothing().returning({ id: jobs.id });
  return rows.length;
}
