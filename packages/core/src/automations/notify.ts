import { and, eq, inArray } from "drizzle-orm";
import type { Tx } from "../db/client.ts";
import { member } from "../db/schema/auth.ts";
import { notifications } from "../db/schema/my-work.ts";

const MAX_SUMMARY = 500;

/**
 * Writes one Inbox entry (kind automation) per recipient who is still in the team, and returns their ids. Unlike
 * assignment and comment notifications, the person whose change triggered the rule gets it too: someone asked for it
 * by making the rule.
 */
export async function writeRuleNotifications(tx: Tx, input: { accountId: string; actorId: string; itemId: string; recipients: string[]; summary: string }): Promise<string[]> {
  const wanted = [...new Set(input.recipients)];
  if (wanted.length === 0) return [];
  // member is Better Auth's table with no row-level security: filter by account explicitly.
  const rows = await tx.select({ userId: member.userId }).from(member)
    .where(and(eq(member.organizationId, input.accountId), inArray(member.userId, wanted)));
  const userIds = rows.map((r) => r.userId);
  if (userIds.length === 0) return [];
  const summary = input.summary.length > MAX_SUMMARY ? `${input.summary.slice(0, MAX_SUMMARY - 1)}…` : input.summary;
  await tx.insert(notifications).values(userIds.map((userId) => ({
    accountId: input.accountId, userId, kind: "automation" as const, itemId: input.itemId, actorId: input.actorId, summary,
  })));
  return userIds;
}
