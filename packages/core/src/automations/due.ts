import { and, eq, isNull, sql } from "drizzle-orm";
import type { Db, Tx } from "../db/client.ts";
import { automations, type JobPayload, jobs } from "../db/schema/automations.ts";
import { items } from "../db/schema/work.ts";
import { withAccount } from "../runtime/tenant.ts";
import { ownTx } from "./own.ts";
import { dateFireAt, nextScheduleRun } from "./time.ts";
import { teamTimeZone } from "./zone.ts";

/** Rules with work to queue, through tuesday_due_automations: ids and account ids only. */
export async function dueAutomations(db: Db, opts: { accountId?: string; now: Date }): Promise<{ id: string; accountId: string }[]> {
  return db.transaction(async (tx) => {
    await tx.execute(sql`set local role tuesday_app`);
    const res = await tx.execute(sql`select id, account_id from tuesday_due_automations(${opts.now.toISOString()}::timestamptz, ${opts.accountId ?? null}::text)`);
    return (res.rows as { id: string; account_id: string }[]).map((r) => ({ id: r.id, accountId: r.account_id }));
  });
}

/**
 * Turns due schedules and arrived dates into jobs, in each team's time zone. A schedule queues once and moves
 * next_run_at forward (missed runs are not caught up). A date rule queues every item whose date plus offset, at the
 * rule's time, falls after checked_until and up to now, then moves checked_until to now.
 */
export async function queueDueWork(
  db: Db, opts: { accountId?: string; now: Date; stopped?: (accountIds: string[]) => Promise<Set<string>> },
): Promise<number> {
  const byAccount = new Map<string, string[]>();
  for (const due of await dueAutomations(db, opts)) byAccount.set(due.accountId, [...(byAccount.get(due.accountId) ?? []), due.id]);
  const stopped = opts.stopped && byAccount.size > 0 ? await opts.stopped([...byAccount.keys()]) : new Set<string>();
  let queued = 0;
  for (const [accountId, ids] of byAccount) {
    // One team's failure (a database error, a rule that can't be scheduled) must not stop the other teams' work.
    try {
      queued += await queueForAccount(db, accountId, ids, opts.now, stopped.has(accountId));
    } catch (err) {
      console.error("[tuesday] queueing scheduled automations failed for a team", accountId, err);
    }
  }
  return queued;
}

/** stopped: a team whose plan ended. Its clocks move as usual but nothing is queued, so paying later releases no backlog. */
async function queueForAccount(db: Db, accountId: string, ids: string[], now: Date, stopped: boolean): Promise<number> {
  return withAccount(db, accountId, async (outer) => {
    const timeZone = await teamTimeZone(ownTx(outer, accountId));
    let n = 0;
    for (const id of ids) {
      // Each rule in its own savepoint: a rule that can't be scheduled is logged and the team's other rules still queue.
      try {
        n += await outer.transaction((tx) => queueRule(tx, accountId, id, now, timeZone, stopped));
      } catch (err) {
        console.error("[tuesday] queueing a scheduled automation failed", id, err);
      }
    }
    return n;
  });
}

async function queueRule(tx: Tx, accountId: string, id: string, now: Date, timeZone: string, stopped: boolean): Promise<number> {
  const { own } = ownTx(tx, accountId);
  const enqueue = async (key: string, payload: JobPayload) => stopped ? 0 :
    (await tx.insert(jobs).values({ accountId, kind: "automation", payload, idempotencyKey: key, runAt: now })
      .onConflictDoNothing({ target: [jobs.accountId, jobs.idempotencyKey] }).returning({ id: jobs.id })).length;
  const [rule] = await tx.select().from(automations).where(and(own(automations), eq(automations.id, id), eq(automations.enabled, true)));
  if (!rule) return 0;
  let n = 0;
  const t = rule.trigger;
  if (t.type === "schedule" && rule.nextRunAt && rule.nextRunAt.getTime() <= now.getTime()) {
    const at = rule.nextRunAt.toISOString();
    n += await enqueue(`${rule.id}:schedule:${at}`, {
      automationId: rule.id, itemId: null, event: { type: "schedule.due", payload: { boardId: rule.boardId, at } }, depth: 1, steps: [],
    });
    await tx.update(automations).set({ nextRunAt: nextScheduleRun(t, now, timeZone) }).where(and(own(automations), eq(automations.id, rule.id)));
  }
  if (t.type === "date_arrives") {
    const from = (rule.checkedUntil ?? now).getTime();
    const rows = await tx.select({ id: items.id, values: items.values }).from(items)
      .where(and(own(items), eq(items.boardId, rule.boardId), isNull(items.parentId), isNull(items.deletedAt)));
    for (const row of rows) {
      const date = (row.values[t.columnId] as { date?: unknown } | undefined)?.date;
      if (typeof date !== "string") continue;
      const fireAt = dateFireAt(date, t.offsetDays, t.time, timeZone).getTime();
      if (Number.isNaN(fireAt) || fireAt <= from || fireAt > now.getTime()) continue;
      n += await enqueue(`${rule.id}:${row.id}:${date}`, {
        automationId: rule.id, itemId: row.id, depth: 1, steps: [],
        event: { type: "date.arrived", payload: { itemId: row.id, boardId: rule.boardId, date, at: new Date(fireAt).toISOString() } },
      });
    }
    await tx.update(automations).set({ checkedUntil: now }).where(and(own(automations), eq(automations.id, rule.id)));
  }
  return n;
}
