import { randomUUID } from "node:crypto";
import { eq } from "drizzle-orm";
import { expect, test } from "vitest";
import { member, organization } from "../src/db/schema/auth.ts";
import { mailboxes } from "../src/db/schema/mail.ts";
import { teamPlans } from "../src/db/schema/plans.ts";
import { stoppedTeams } from "../src/plans/access.ts";
import { activatePlan, extendTrial, listPlans, setFreeForever, startTrial } from "../src/plans/store.ts";
import { db, insertAccount, insertUser } from "./helpers.ts";

const DAY = 86_400_000;
const at = (iso: string) => new Date(iso);
const NOW = at("2027-03-01T12:00:00Z");
const plus = (date: Date, days: number) => new Date(date.getTime() + days * DAY);

const rowOf = async (accountId: string) => (await db.select().from(teamPlans).where(eq(teamPlans.accountId, accountId)))[0];
const setRow = (accountId: string, values: Partial<typeof teamPlans.$inferInsert> & { status: "trial" | "active" | "free_forever" }) =>
  db.insert(teamPlans).values({ accountId, ...values }).onConflictDoUpdate({ target: teamPlans.accountId, set: values });
const join = (accountId: string, userId: string, role: "owner" | "admin" | "member") =>
  db.insert(member).values({ id: randomUUID(), organizationId: accountId, userId, role, createdAt: new Date() });

/** A team of someone else's that `userId` joins with this role, on this plan row. */
async function otherTeam(userId: string, role: "admin" | "member", row: Parameters<typeof setRow>[1]) {
  const accountId = await insertAccount(await insertUser());
  await join(accountId, userId, role);
  await setRow(accountId, row);
  return accountId;
}

test("a first team gets a 14-day trial, made by its creator", async () => {
  const userId = await insertUser();
  const accountId = await insertAccount(userId);
  await startTrial(db, { accountId, userId, now: NOW });
  expect(await rowOf(accountId)).toMatchObject({ status: "trial", plan: null, trialEndsAt: plus(NOW, 14), createdBy: userId });
});

test("starting a trial twice keeps the first row", async () => {
  const userId = await insertUser();
  const accountId = await insertAccount(userId);
  await startTrial(db, { accountId, userId, now: NOW });
  await startTrial(db, { accountId, userId, now: plus(NOW, 3) });
  expect((await rowOf(accountId))!.trialEndsAt).toEqual(plus(NOW, 14));
});

test("a second team by the same person takes the first one's trial end, also after it ended", async () => {
  const userId = await insertUser();
  const first = await insertAccount(userId);
  await startTrial(db, { accountId: first, userId, now: NOW });
  const second = await insertAccount(userId);
  await startTrial(db, { accountId: second, userId, now: plus(NOW, 5) });
  expect((await rowOf(second))!.trialEndsAt).toEqual(plus(NOW, 14));
  const third = await insertAccount(userId);
  await startTrial(db, { accountId: third, userId, now: plus(NOW, 30) });
  expect((await rowOf(third))!.trialEndsAt).toEqual(plus(NOW, 14));
});

test("two teams made at once by one person share one trial", async () => {
  const userId = await insertUser();
  const [a, b] = await Promise.all([insertAccount(userId), insertAccount(userId)]);
  await Promise.all([startTrial(db, { accountId: a!, userId, now: NOW }), startTrial(db, { accountId: b!, userId, now: plus(NOW, 1) })]);
  const ends = [(await rowOf(a!))!.trialEndsAt!.getTime(), (await rowOf(b!))!.trialEndsAt!.getTime()];
  expect(ends[0]).toBe(ends[1]);
});

test("an owner or admin of a working paid team or a free_forever team gets a fresh 14 days", async () => {
  for (const row of [
    { status: "active", plan: "team", paidUntil: plus(NOW, 100) },
    { status: "free_forever" },
  ] as const) {
    const userId = await insertUser();
    const old = await insertAccount(userId);
    await startTrial(db, { accountId: old, userId, now: plus(NOW, -60) });
    await otherTeam(userId, "admin", row);
    const fresh = await insertAccount(userId);
    await startTrial(db, { accountId: fresh, userId, now: NOW });
    expect((await rowOf(fresh))!.trialEndsAt).toEqual(plus(NOW, 14));
  }
  // Owner of a free_forever team.
  const userId = await insertUser();
  const old = await insertAccount(userId);
  await startTrial(db, { accountId: old, userId, now: plus(NOW, -60) });
  await setRow(old, { status: "free_forever" });
  const fresh = await insertAccount(userId);
  await startTrial(db, { accountId: fresh, userId, now: NOW });
  expect((await rowOf(fresh))!.trialEndsAt).toEqual(plus(NOW, 14));
});

test("a plain member of a free_forever team, or an admin of a lapsed paid team, keeps their earlier trial end", async () => {
  for (const [role, row] of [
    ["member", { status: "free_forever" }],
    ["admin", { status: "active", plan: "team", paidUntil: plus(NOW, -20) }],
  ] as const) {
    const userId = await insertUser();
    const old = await insertAccount(userId);
    await startTrial(db, { accountId: old, userId, now: plus(NOW, -60) });
    await otherTeam(userId, role, row);
    const next = await insertAccount(userId);
    await startTrial(db, { accountId: next, userId, now: NOW });
    expect((await rowOf(next))!.trialEndsAt).toEqual(plus(NOW, -46));
  }
});

test("activatePlan sets plan, paid-until and billing, and resumes a team that was not working", async () => {
  const userId = await insertUser();
  const accountId = await insertAccount(userId);
  await startTrial(db, { accountId, userId, now: plus(NOW, -20) });
  const until = at("2028-03-01T00:00:00Z");
  const change = await activatePlan(db, { accountId, plan: "growth", until, billing: "yearly", note: "Invoice 7", now: NOW });
  expect(change).toMatchObject({
    accountId, teamName: "Test Co",
    before: { status: "trial", plan: null, state: "locked" },
    after: { status: "active", plan: "growth", paidUntil: until, billing: "yearly", note: "Invoice 7", state: "full" },
  });
  expect(await rowOf(accountId)).toMatchObject({ status: "active", plan: "growth", paidUntil: until, billing: "yearly", resumedAt: NOW });
});

test("activatePlan on a working team leaves resumed_at alone, keeps billing when not given, and takes a member limit", async () => {
  const userId = await insertUser();
  const accountId = await insertAccount(userId);
  await startTrial(db, { accountId, userId, now: NOW });
  await activatePlan(db, { accountId, plan: "team", until: at("2028-01-01T00:00:00Z"), billing: "monthly", now: plus(NOW, 1) });
  expect((await rowOf(accountId))!.resumedAt).toBeNull();
  await activatePlan(db, { accountId, plan: "team", until: at("2029-01-01T00:00:00Z"), memberLimit: 25, now: plus(NOW, 2) });
  expect(await rowOf(accountId)).toMatchObject({ billing: "monthly", memberLimit: 25, paidUntil: at("2029-01-01T00:00:00Z"), resumedAt: null });
  // Renewing keeps the limit; a bigger plan brings its own.
  await activatePlan(db, { accountId, plan: "team", until: at("2030-01-01T00:00:00Z"), now: plus(NOW, 3) });
  expect((await rowOf(accountId))?.memberLimit).toBe(25);
  const upgraded = await activatePlan(db, { accountId, plan: "growth", until: at("2030-01-01T00:00:00Z"), now: plus(NOW, 4) });
  expect(upgraded.after.memberLimit).toBe(50);
});

test("activatePlan takes a mailbox limit, kept on renewal and dropped for a bigger plan", async () => {
  const userId = await insertUser();
  const accountId = await insertAccount(userId);
  await startTrial(db, { accountId, userId, now: NOW });
  const first = await activatePlan(db, { accountId, plan: "team", until: at("2028-01-01T00:00:00Z"), mailboxLimit: 3, now: plus(NOW, 1) });
  expect(first.before.mailboxLimit).toBe(5);
  expect(first.after).toMatchObject({ memberLimit: 15, mailboxLimit: 3 });
  await activatePlan(db, { accountId, plan: "team", until: at("2029-01-01T00:00:00Z"), now: plus(NOW, 2) });
  expect((await rowOf(accountId))?.mailboxLimit).toBe(3);
  const upgraded = await activatePlan(db, { accountId, plan: "growth", until: at("2029-01-01T00:00:00Z"), now: plus(NOW, 3) });
  expect(upgraded.after.mailboxLimit).toBe(5);
  await expect(activatePlan(db, { accountId, plan: "growth", until: plus(NOW, 30), mailboxLimit: 1.5, now: NOW })).rejects.toMatchObject({
    code: "invalid", message: "The mailbox limit has to be a whole number above 0.",
  });
});

test("activatePlan refuses a date in the past, an unknown plan and a bad member limit", async () => {
  const userId = await insertUser();
  const accountId = await insertAccount(userId);
  await startTrial(db, { accountId, userId, now: NOW });
  await expect(activatePlan(db, { accountId, plan: "team", until: NOW, now: NOW })).rejects.toMatchObject({ code: "invalid" });
  await expect(activatePlan(db, { accountId, plan: "huge" as never, until: plus(NOW, 30), now: NOW })).rejects.toMatchObject({ code: "invalid" });
  await expect(activatePlan(db, { accountId, plan: "team", until: plus(NOW, 30), memberLimit: 0, now: NOW })).rejects.toMatchObject({ code: "invalid" });
  expect((await rowOf(accountId))!.status).toBe("trial");
});

test("activatePlan writes a row for a team that had none", async () => {
  const accountId = await insertAccount(await insertUser());
  const change = await activatePlan(db, { accountId, plan: "business", until: plus(NOW, 365), now: NOW });
  expect(change.before).toMatchObject({ status: null, state: "locked" });
  expect(await rowOf(accountId)).toMatchObject({ status: "active", plan: "business", resumedAt: NOW });
});

test("extendTrial counts from the later of now and the current end", async () => {
  const userId = await insertUser();
  const running = await insertAccount(userId);
  await startTrial(db, { accountId: running, userId, now: NOW });
  const change = await extendTrial(db, { accountId: running, days: 7, now: plus(NOW, 2) });
  expect(change.after.trialEndsAt).toEqual(plus(NOW, 21));
  expect((await rowOf(running))!.resumedAt).toBeNull();

  const ended = await insertAccount(await insertUser());
  await setRow(ended, { status: "trial", trialEndsAt: plus(NOW, -10) });
  await extendTrial(db, { accountId: ended, days: 7, now: NOW });
  expect(await rowOf(ended)).toMatchObject({ trialEndsAt: plus(NOW, 7), resumedAt: NOW });
});

test("extendTrial refuses a team that is not on a trial and a bad number of days", async () => {
  const paid = await insertAccount(await insertUser());
  await setRow(paid, { status: "active", plan: "team", paidUntil: plus(NOW, 30) });
  await expect(extendTrial(db, { accountId: paid, days: 7, now: NOW })).rejects.toMatchObject({ code: "invalid" });
  const none = await insertAccount(await insertUser());
  await expect(extendTrial(db, { accountId: none, days: 7, now: NOW })).rejects.toMatchObject({ code: "invalid" });
  const trial = await insertAccount(await insertUser());
  await setRow(trial, { status: "trial", trialEndsAt: plus(NOW, 3) });
  await expect(extendTrial(db, { accountId: trial, days: 0, now: NOW })).rejects.toMatchObject({ code: "invalid" });
  await expect(extendTrial(db, { accountId: trial, days: 1.5, now: NOW })).rejects.toMatchObject({ code: "invalid" });
});

test("setFreeForever makes any team free for good", async () => {
  const accountId = await insertAccount(await insertUser());
  await setRow(accountId, { status: "trial", trialEndsAt: plus(NOW, -3) });
  const change = await setFreeForever(db, { accountId, now: NOW });
  expect(change).toMatchObject({ before: { status: "trial", state: "locked" }, after: { status: "free_forever", state: "full" } });
  expect(await rowOf(accountId)).toMatchObject({ status: "free_forever", resumedAt: NOW });
});

test("an unknown team is not_found for every command", async () => {
  const accountId = randomUUID();
  await expect(activatePlan(db, { accountId, plan: "team", until: plus(NOW, 30), now: NOW })).rejects.toMatchObject({ code: "not_found" });
  await expect(extendTrial(db, { accountId, days: 7, now: NOW })).rejects.toMatchObject({ code: "not_found" });
  await expect(setFreeForever(db, { accountId, now: NOW })).rejects.toMatchObject({ code: "not_found" });
});

test("listPlans shows every team with its state, members and limit, and teams with no row", async () => {
  const userId = await insertUser();
  const accountId = await insertAccount(userId);
  await db.update(organization).set({ name: `List ${accountId}` }).where(eq(organization.id, accountId));
  await join(accountId, await insertUser(), "member");
  await activatePlan(db, { accountId, plan: "team", until: plus(NOW, 30), now: NOW });
  await db.insert(mailboxes).values({ accountId, address: `${accountId}@x.test`, name: "Sales", secret: "sealed" });
  const bare = await insertAccount(await insertUser());
  const rows = await listPlans(db, NOW);
  expect(rows.find((r) => r.accountId === accountId)).toMatchObject({
    teamName: `List ${accountId}`, status: "active", plan: "team", state: "full", members: 2, memberLimit: 15, paidUntil: plus(NOW, 30),
    mailboxes: 1, mailboxLimit: 2,
  });
  expect(rows.find((r) => r.accountId === bare)).toMatchObject({
    status: null, plan: null, state: "locked", members: 1, memberLimit: null, mailboxes: 0, mailboxLimit: null,
  });
});

test("stoppedTeams returns the teams that are not working, including ones with no row", async () => {
  const working = await insertAccount(await insertUser());
  await setRow(working, { status: "active", plan: "team", paidUntil: plus(NOW, -1) }); // grace
  const readOnly = await insertAccount(await insertUser());
  await setRow(readOnly, { status: "active", plan: "team", paidUntil: plus(NOW, -20) });
  const ended = await insertAccount(await insertUser());
  await setRow(ended, { status: "trial", trialEndsAt: NOW });
  const none = await insertAccount(await insertUser());
  expect(await stoppedTeams(db, [working, readOnly, ended, none], NOW)).toEqual(new Set([readOnly, ended, none]));
  expect(await stoppedTeams(db, [], NOW)).toEqual(new Set());
});
