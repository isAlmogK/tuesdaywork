import { and, asc, eq, inArray, sql } from "drizzle-orm";
import { ownTx } from "../automations/own.ts";
import type { Db } from "../db/client.ts";
import { jobs } from "../db/schema/automations.ts";
import { notifications } from "../db/schema/my-work.ts";
import { withAccount } from "../runtime/tenant.ts";

/** How long an Inbox entry waits before it is emailed (unless read by then). */
export const EMAIL_DELAY_MS = 10 * 60_000;

/** People with a pending row at least EMAIL_DELAY_MS old, through tuesday_due_notification_emails: ids only. */
async function duePeople(db: Db, opts: { accountId?: string; now: Date }): Promise<{ accountId: string; userId: string }[]> {
  return db.transaction(async (tx) => {
    await tx.execute(sql`set local role tuesday_app`);
    const res = await tx.execute(sql`select account_id, user_id from tuesday_due_notification_emails(${opts.now.toISOString()}::timestamptz, ${opts.accountId ?? null}::text)`);
    return (res.rows as { account_id: string; user_id: string }[]).map((r) => ({ accountId: r.account_id, userId: r.user_id }));
  });
}

/**
 * The sweep, run from the runner's maintenance step: for each person with a due pending row, mark all their pending
 * rows queued and add one notification_email job (newer rows ride along, which is the bundling). Without a mailer, or
 * for a team whose plan ended (stopped), the due rows are skipped instead. One person's failure is logged and the rest carry on.
 */
export async function queueNotificationEmails(
  db: Db, opts: { accountId?: string; now: Date; mailEnabled: boolean; stopped?: (accountIds: string[]) => Promise<Set<string>> },
): Promise<number> {
  let queued = 0;
  const people = await duePeople(db, opts);
  // A team whose plan ended sends nothing: its due rows are skipped, as on a server without a mailer.
  const stopped = opts.stopped && people.length > 0 ? await opts.stopped(people.map((p) => p.accountId)) : new Set<string>();
  for (const due of people) {
    const mailEnabled = opts.mailEnabled && !stopped.has(due.accountId);
    try {
      queued += await withAccount(db, due.accountId, async (tx) => {
        const { own } = ownTx(tx, due.accountId);
        const mine = and(own(notifications), eq(notifications.userId, due.userId), eq(notifications.emailState, "pending"));
        const rows = await tx.select({ id: notifications.id, createdAt: notifications.createdAt }).from(notifications)
          .where(mine).orderBy(asc(notifications.createdAt), asc(notifications.id)).for("update", { skipLocked: true });
        const oldest = rows[0];
        // Another sweep holds these rows, or they were read meanwhile: nothing to do.
        if (!oldest || oldest.createdAt.getTime() > opts.now.getTime() - EMAIL_DELAY_MS) return 0;
        const ids = rows.map((r) => r.id);
        if (!mailEnabled) {
          // Only the due rows; newer ones are skipped by a later sweep once they're due.
          const dueIds = rows.filter((r) => r.createdAt.getTime() <= opts.now.getTime() - EMAIL_DELAY_MS).map((r) => r.id);
          await tx.update(notifications).set({ emailState: "skipped" }).where(and(own(notifications), inArray(notifications.id, dueIds)));
          return 0;
        }
        const [job] = await tx.insert(jobs).values({
          accountId: due.accountId, kind: "notification_email", runAt: opts.now,
          payload: { notificationEmail: { userId: due.userId, notificationIds: ids } }, idempotencyKey: `notify-email:${oldest.id}`,
        }).onConflictDoNothing({ target: [jobs.accountId, jobs.idempotencyKey] }).returning({ id: jobs.id });
        if (!job) return 0;
        await tx.update(notifications).set({ emailState: "queued", emailJobId: job.id }).where(and(own(notifications), inArray(notifications.id, ids)));
        return 1;
      });
    } catch (err) {
      console.error("[tuesday] queueing a notification email failed", due.accountId, err);
    }
  }
  return queued;
}
