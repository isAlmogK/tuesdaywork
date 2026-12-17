import { eq } from "drizzle-orm";
import { expect, test } from "vitest";
import { planEmails, teamPlans } from "../src/db/schema/plans.ts";
import { runAction } from "../src/runtime/run.ts";
import { withAccount } from "../src/runtime/tenant.ts";
import { addMember, bus, createTestAccount, db, insertAccount, insertUser } from "./helpers.ts";

const denied = { cause: { message: expect.stringMatching(/permission denied/) } };
const LATER = new Date("2030-01-01T00:00:00Z");

async function twoTeams() {
  const a = await insertAccount(await insertUser());
  const b = await insertAccount(await insertUser());
  await db.insert(teamPlans).values([
    { accountId: a, status: "trial", trialEndsAt: LATER },
    { accountId: b, status: "free_forever" },
  ]);
  return { a, b };
}

test("tuesday_app selects only its own team's plan row", async () => {
  const { a } = await twoTeams();
  const rows = await withAccount(db, a, (tx) => tx.select().from(teamPlans));
  expect(rows.map((r) => r.accountId)).toEqual([a]);
});

test("tuesday_app may not insert, update or delete plan rows, even its own", async () => {
  const { a } = await twoTeams();
  const fresh = await insertAccount(await insertUser());
  await expect(withAccount(db, fresh, (tx) => tx.insert(teamPlans).values({ accountId: fresh, status: "free_forever" }))).rejects.toMatchObject(denied);
  await expect(withAccount(db, a, (tx) => tx.update(teamPlans).set({ status: "free_forever" }).where(eq(teamPlans.accountId, a)))).rejects.toMatchObject(denied);
  await expect(withAccount(db, a, (tx) => tx.delete(teamPlans).where(eq(teamPlans.accountId, a)))).rejects.toMatchObject(denied);
  expect((await db.select().from(teamPlans).where(eq(teamPlans.accountId, a)))[0]).toMatchObject({ status: "trial" });
});

test("tuesday_app can't read plan emails", async () => {
  const { a } = await twoTeams();
  await db.insert(planEmails).values({ accountId: a, kind: "trial_ending", ref: "2030-01-01" });
  await expect(withAccount(db, a, (tx) => tx.select().from(planEmails))).rejects.toMatchObject(denied);
});

test("plan.get: a trial team sees its state, dates and members, for plain members too", async () => {
  const a = await createTestAccount();
  const mate = await addMember(a.accountId);
  const ends = new Date(Date.now() + 5 * 86_400_000);
  await db.insert(teamPlans).values({ accountId: a.accountId, status: "trial", trialEndsAt: ends, createdBy: a.userId });
  const expected = {
    state: "full", status: "trial", plan: null, billing: null, trialEndsAt: ends.toISOString(), paidUntil: null,
    endsAt: ends.toISOString(), lockedAt: ends.toISOString(), deleteAt: new Date(ends.getTime() + 90 * 86_400_000).toISOString(),
    members: 2, memberLimit: null, mailboxes: 0, mailboxLimit: 5, invoiceRequestedAt: null,
  };
  expect(await a.call("plan.get", {})).toEqual(expected);
  expect(await mate.call("plan.get", {})).toEqual(expected);
});

test("plan.get: a paid team gets its plan's member limit unless the row overrides it", async () => {
  const a = await createTestAccount();
  const paidUntil = new Date("2099-01-01T00:00:00Z");
  await db.insert(teamPlans).values({ accountId: a.accountId, status: "active", plan: "team", paidUntil, billing: "yearly" });
  expect(await a.call("plan.get", {})).toMatchObject({ state: "full", status: "active", plan: "team", billing: "yearly", paidUntil: paidUntil.toISOString(), memberLimit: 15, members: 1 });
  await db.update(teamPlans).set({ memberLimit: 25 }).where(eq(teamPlans.accountId, a.accountId));
  expect(await a.call("plan.get", {})).toMatchObject({ memberLimit: 25 });
});

test("plan.get: a team with no row is locked with no status (full on a server without plans), and never sees another team's plan", async () => {
  const a = await createTestAccount();
  await db.insert(teamPlans).values({ accountId: a.accountId, status: "free_forever" });
  const b = await createTestAccount();
  const cloud = await runAction({ db, bus, plans: "cloud" }, { name: "plan.get", input: {}, accountId: b.accountId, actor: b.actor });
  expect(await b.call("plan.get", {})).toEqual({ ...(cloud as object), state: "full" });
  expect(cloud).toEqual({
    state: "locked", status: null, plan: null, billing: null, trialEndsAt: null, paidUntil: null,
    endsAt: null, lockedAt: null, deleteAt: null, members: 1, memberLimit: null, mailboxes: 0, mailboxLimit: null, invoiceRequestedAt: null,
  });
  expect(await a.call("plan.get", {})).toMatchObject({ state: "full", status: "free_forever", memberLimit: null, mailboxLimit: null });
});
