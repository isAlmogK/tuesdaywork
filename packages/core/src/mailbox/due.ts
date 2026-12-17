import { sql } from "drizzle-orm";
import type { Db } from "../db/client.ts";
import { jobs } from "../db/schema/automations.ts";
import { withAccount } from "../runtime/tenant.ts";

/**
 * Queues a check for every mailbox that is due (active, not checked in the last 60 seconds, no check waiting),
 * through tuesday_due_mailboxes: ids and account ids only. enabled is false on a server without TUESDAY_SECRET_KEY.
 */
export async function queueMailboxSyncs(
  db: Db, opts: { accountId?: string; now: Date; enabled: boolean; stopped?: (accountIds: string[]) => Promise<Set<string>> },
): Promise<number> {
  if (!opts.enabled) return 0;
  const found = await db.transaction(async (tx) => {
    await tx.execute(sql`set local role tuesday_app`);
    const res = await tx.execute(sql`select id, account_id from tuesday_due_mailboxes(${opts.now.toISOString()}::timestamptz, ${opts.accountId ?? null}::text)`);
    return (res.rows as { id: string; account_id: string }[]).map((r) => ({ id: r.id, accountId: r.account_id }));
  });
  // A team whose plan ended checks no mail; what arrives meanwhile is read once it works again (and starts no rules).
  const stopped = opts.stopped && found.length > 0 ? await opts.stopped(found.map((b) => b.accountId)) : new Set<string>();
  const due = found.filter((b) => !stopped.has(b.accountId));
  const minute = Math.floor(opts.now.getTime() / 60_000);
  let queued = 0;
  for (const box of due) {
    // One team's failure must not stop the other teams' checks.
    try {
      const rows = await withAccount(db, box.accountId, (tx) => tx.insert(jobs).values({
        accountId: box.accountId, kind: "mailbox_sync", runAt: opts.now, payload: { mailbox: "sync", mailboxId: box.id },
        idempotencyKey: `mailbox_sync:${box.id}:${minute}`,
      }).onConflictDoNothing({ target: [jobs.accountId, jobs.idempotencyKey] }).returning({ id: jobs.id }));
      queued += rows.length;
    } catch (err) {
      console.error("[tuesday] queueing a mailbox check failed", box.accountId, err);
    }
  }
  return queued;
}
