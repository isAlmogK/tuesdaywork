import { and, desc, eq, isNull } from "drizzle-orm";
import { decryptSecret } from "../ai/crypto.ts";
import { writeRuleNotifications } from "../automations/notify.ts";
import type { OwnTx } from "../automations/own.ts";
import { webhookDepsFromEnv } from "../automations/webhook.ts";
import { type LookupSourceRow, lookupSources } from "../db/schema/lookup.ts";
import { items } from "../db/schema/work.ts";
import { instantlyLookup } from "./instantly.ts";
import type { LookupRequest, LookupResult, LookupRuntime } from "./types.ts";
import { urlLookup } from "./url.ts";

/** Asks one source who a sender is. Throws LookupRefused (the source's admin must fix it), LookupTrouble or a retryable WebhookError. */
export async function lookUp(rt: LookupRuntime, source: Pick<LookupSourceRow, "kind" | "url" | "secret">, req: LookupRequest): Promise<LookupResult> {
  const secret = decryptSecret(source.secret, rt.secret);
  if (source.kind === "instantly") return instantlyLookup(rt.fetch, secret, req.email);
  return urlLookup(rt.webhook ?? webhookDepsFromEnv(), { url: source.url ?? "", signingSecret: secret }, req);
}

/**
 * Marks an active source as needing attention and tells the admin who added it, once. An Inbox row needs an item, so it
 * is written on the board's newest item; a board with no items gets none (Settings → Email and the run still say so).
 * Returns the user ids told.
 */
export async function markSourceNeedsAttention(ctx: OwnTx, source: Pick<LookupSourceRow, "id" | "name" | "createdBy">, boardId: string, reason: string): Promise<string[]> {
  const changed = await ctx.tx.update(lookupSources).set({ status: "needs_attention", lastError: reason })
    .where(and(ctx.own(lookupSources), eq(lookupSources.id, source.id), eq(lookupSources.status, "active"))).returning({ id: lookupSources.id });
  if (changed.length === 0 || !source.createdBy) return [];
  const [newest] = await ctx.tx.select({ id: items.id }).from(items)
    .where(and(ctx.own(items), eq(items.boardId, boardId), isNull(items.parentId), isNull(items.deletedAt))).orderBy(desc(items.createdAt)).limit(1);
  if (!newest) return [];
  return writeRuleNotifications(ctx.tx, {
    accountId: ctx.accountId, actorId: source.createdBy, itemId: newest.id, recipients: [source.createdBy],
    summary: `${source.name} needs attention: ${reason.replace(/\.$/, "")}. Open Settings → Email.`,
  });
}
