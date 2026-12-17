import { eq, sql } from "drizzle-orm";
import { expect, test } from "vitest";
import type { Tx } from "../src/db/client.ts";
import { automationRuns, automations, jobs } from "../src/db/schema/automations.ts";
import { boards, workspaces } from "../src/db/schema/work.ts";
import { withAccount } from "../src/runtime/tenant.ts";
import { db, insertAccount, insertUser } from "./helpers.ts";

async function seed() {
  const userId = await insertUser();
  const accountId = await insertAccount(userId);
  const [ws] = await db.insert(workspaces).values({ position: 1, accountId, name: "Ops" }).returning();
  const [board] = await db.insert(boards).values({ accountId, workspaceId: ws!.id, name: "Board", position: 1 }).returning();
  const [rule] = await db.insert(automations).values({
    accountId, boardId: board!.id, trigger: { type: "item_created" }, actions: [{ type: "post_comment", body: "hi" }],
    webhookSecret: "secret", createdBy: userId,
  }).returning();
  return { userId, accountId, boardId: board!.id, ruleId: rule!.id };
}

/** tuesday_app with no team set: what the runner's claim transaction sees. */
const asApp = <T>(fn: (tx: Tx) => Promise<T>) => db.transaction(async (tx) => {
  await tx.execute(sql`set local role tuesday_app`);
  return fn(tx);
});

// Times in 2000 keep these claims away from jobs other test files queue at the real time.
const PAST = new Date("2000-01-01T00:00:00Z");
const payload = (ruleId: string) => ({ automationId: ruleId, itemId: null, event: { type: "test", payload: {} }, depth: 1, steps: [] });

test("each automations table hides other teams' rows and refuses writes for them", async () => {
  const a = await seed();
  const b = await seed();
  await db.insert(jobs).values({ accountId: a.accountId, kind: "automation", payload: payload(a.ruleId), idempotencyKey: "k1" });
  await db.insert(automationRuns).values({ accountId: a.accountId, automationId: a.ruleId, event: {}, status: "succeeded" });
  for (const table of [automations, jobs, automationRuns]) {
    expect(await withAccount(db, b.accountId, (tx) => tx.select().from(table).where(eq(table.accountId, a.accountId)))).toEqual([]);
    expect(await withAccount(db, a.accountId, (tx) => tx.select().from(table).where(eq(table.accountId, a.accountId)))).toHaveLength(1);
  }
  await expect(withAccount(db, a.accountId, (tx) => tx.insert(jobs).values({ accountId: b.accountId, kind: "automation", payload: payload(b.ruleId), idempotencyKey: "x" })))
    .rejects.toMatchObject({ cause: { message: expect.stringMatching(/row-level security/) } });
});

test("the same idempotency key is queued once per team", async () => {
  const a = await seed();
  const insert = () => db.insert(jobs).values({ accountId: a.accountId, kind: "automation", payload: payload(a.ruleId), idempotencyKey: "same" })
    .onConflictDoNothing({ target: [jobs.accountId, jobs.idempotencyKey] }).returning({ id: jobs.id });
  expect(await insert()).toHaveLength(1);
  expect(await insert()).toHaveLength(0);
});

test("tuesday_claim_jobs claims due jobs once, returns only ids and account ids, and reclaims expired locks", async () => {
  const a = await seed();
  const [job] = await db.insert(jobs).values({
    accountId: a.accountId, kind: "automation", payload: payload(a.ruleId), idempotencyKey: "claim", runAt: new Date(PAST.getTime() - 1000),
  }).returning();
  // Without a team, row-level security shows tuesday_app no jobs at all; the function is the only way across.
  expect(await asApp((tx) => tx.select().from(jobs))).toEqual([]);
  const claim = (now: Date, accountId: string | null) => asApp(async (tx) =>
    (await tx.execute(sql`select * from tuesday_claim_jobs(10, ${accountId}::text, ${now.toISOString()}::timestamptz)`)).rows);
  const claimed = await claim(PAST, null);
  expect(claimed).toContainEqual({ id: job!.id, account_id: a.accountId });
  for (const row of claimed) expect(Object.keys(row).sort()).toEqual(["account_id", "id"]);
  expect(await claim(PAST, a.accountId)).toEqual([]);
  const [locked] = await db.select().from(jobs).where(eq(jobs.id, job!.id));
  expect(locked).toMatchObject({ status: "running", attempts: 1, lockedUntil: new Date(PAST.getTime() + 120_000) });
  // A crashed worker never finishes the job; once the lock passes it is claimed again.
  expect(await claim(new Date(PAST.getTime() + 121_000), a.accountId)).toEqual([{ id: job!.id, account_id: a.accountId }]);
  expect((await db.select().from(jobs).where(eq(jobs.id, job!.id)))[0]!.attempts).toBe(2);
});

test("tuesday_due_automations lists due schedules and date rules, only ids and account ids", async () => {
  const a = await seed();
  const b = await seed();
  await db.update(automations).set({ trigger: { type: "schedule", every: "day", time: "09:00" }, nextRunAt: new Date(PAST.getTime() - 1000) }).where(eq(automations.id, a.ruleId));
  await db.update(automations).set({ trigger: { type: "date_arrives", columnId: a.boardId, offsetDays: 0, time: "09:00" }, checkedUntil: new Date(PAST.getTime() - 120_000) }).where(eq(automations.id, b.ruleId));
  const due = (accountId: string | null) => asApp(async (tx) =>
    (await tx.execute(sql`select * from tuesday_due_automations(${PAST.toISOString()}::timestamptz, ${accountId}::text)`)).rows);
  expect(await due(a.accountId)).toEqual([{ id: a.ruleId, account_id: a.accountId }]);
  expect(await due(b.accountId)).toEqual([{ id: b.ruleId, account_id: b.accountId }]);
  await db.update(automations).set({ enabled: false }).where(eq(automations.id, a.ruleId));
  expect(await due(a.accountId)).toEqual([]);
});

test("only tuesday_app may execute the claim functions", async () => {
  const rows = (await db.execute(sql`
    select has_function_privilege('public', 'tuesday_claim_jobs(integer, text, timestamptz)', 'execute') as public_claim,
           has_function_privilege('public', 'tuesday_due_automations(timestamptz, text)', 'execute') as public_due,
           has_function_privilege('tuesday_app', 'tuesday_claim_jobs(integer, text, timestamptz)', 'execute') as app_claim,
           has_function_privilege('tuesday_app', 'tuesday_due_automations(timestamptz, text)', 'execute') as app_due`)).rows;
  expect(rows).toEqual([{ public_claim: false, public_due: false, app_claim: true, app_due: true }]);
});

test("account_settings has a time zone and activity can name an automation", async () => {
  const a = await seed();
  await withAccount(db, a.accountId, async (tx) => {
    await tx.execute(sql`insert into account_settings (account_id, time_zone) values (${a.accountId}, 'Europe/London')`);
    expect((await tx.execute(sql`select time_zone from account_settings`)).rows).toEqual([{ time_zone: "Europe/London" }]);
    await tx.execute(sql`select automation_id from activity limit 1`);
  });
});
