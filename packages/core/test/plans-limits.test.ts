import { randomUUID } from "node:crypto";
import { eq } from "drizzle-orm";
import { expect, test } from "vitest";
import { createAuth, PLAN_LIMIT } from "../src/auth/auth.ts";
import { invitation, member, user } from "../src/db/schema/auth.ts";
import { teamPlans } from "../src/db/schema/plans.ts";
import { limitMessage, mailboxLimitFor, memberLimitFor, PLAN_MAILBOXES, type PlansMode, TRIAL_MAILBOXES } from "../src/plans/plans.ts";
import { runAction } from "../src/runtime/run.ts";
import { fakeMail, testMailboxes } from "./fake-mailbox.ts";
import { bus, createTestAccount, db, type TestAccount } from "./helpers.ts";

const DAY = 86_400_000;
const inDays = (n: number) => new Date(Date.now() + n * DAY);
type Row = Omit<typeof teamPlans.$inferInsert, "accountId">;
/** Plan rows are written through the owner connection, as the plan commands do. */
const setPlan = (accountId: string, row: Row) =>
  db.insert(teamPlans).values({ accountId, ...row }).onConflictDoUpdate({ target: teamPlans.accountId, set: row });

const TEAM: Row = { status: "active", plan: "team", paidUntil: inDays(30), memberLimit: null, mailboxLimit: null };
const BUSINESS: Row = { status: "active", plan: "business", paidUntil: inDays(30), memberLimit: null, mailboxLimit: null };

function authFor(plans: PlansMode) {
  const sent: { email: string; url: string }[] = [];
  const auth = createAuth(db, {
    baseURL: "http://localhost:3000", disableRateLimit: true, plans, sendMagicLink: async (email, url) => { sent.push({ email, url }); },
  });
  const signIn = async (email = `${randomUUID()}@test.local`) => {
    await auth.api.signInMagicLink({ body: { email }, headers: new Headers() });
    const token = new URL(sent.at(-1)!.url).searchParams.get("token") ?? "";
    const res = await auth.api.magicLinkVerify({ query: { token }, headers: new Headers(), asResponse: true });
    return new Headers({ cookie: res.headers.getSetCookie().map((c) => c.split(";")[0]).join("; ") });
  };
  return { auth, signIn };
}

/** A team made through Better Auth by a signed-in owner, then grown to `members` with people added straight to the table. */
async function teamOf(plans: PlansMode, members: number) {
  const { auth, signIn } = authFor(plans);
  const owner = await signIn();
  const org = (await auth.api.createOrganization({ body: { name: "Limit Co", slug: randomUUID() }, headers: owner }))!;
  const now = new Date();
  const extra = Array.from({ length: members - 1 }, () => randomUUID());
  if (extra.length > 0) {
    await db.insert(user).values(extra.map((id) => ({ id, name: "Mate", email: `${id}@test.local`, emailVerified: true, createdAt: now, updatedAt: now })));
    await db.insert(member).values(extra.map((userId) => ({ id: randomUUID(), organizationId: org.id, userId, role: "member", createdAt: now })));
  }
  const invite = (email = `${randomUUID()}@test.local`, resend?: boolean) =>
    auth.api.createInvitation({ body: { email, role: "member", organizationId: org.id, ...(resend ? { resend } : {}) }, headers: owner });
  /** Invites a new person, who signs in and accepts. */
  const join = async () => {
    const email = `${randomUUID()}@test.local`;
    const pending = await invite(email);
    return auth.api.acceptInvitation({ body: { invitationId: pending.id }, headers: await signIn(email) });
  };
  const count = async () => (await db.select({ id: member.id }).from(member).where(eq(member.organizationId, org.id))).length;
  return { auth, signIn, owner, accountId: org.id, invite, join, count };
}

test("Better Auth's own limits don't stop a team at 100 members or 100 pending invitations", async () => {
  for (const [plans, row] of [["off", null], ["cloud", BUSINESS]] as const) {
    const team = await teamOf(plans, 100);
    if (row) await setPlan(team.accountId, row);
    await team.join();
    expect(await team.count()).toBe(101);
    const ownerId = (await team.auth.api.getSession({ headers: team.owner }))!.user.id;
    await db.insert(invitation).values(Array.from({ length: 100 }, () => ({
      id: randomUUID(), organizationId: team.accountId, email: `${randomUUID()}@test.local`, role: "member", status: "pending",
      expiresAt: inDays(2), inviterId: ownerId,
    })));
    expect(await team.invite()).toMatchObject({ status: "pending" });
  }
}, 60_000);

test("each plan's limits; a team's override beats the plan's; trials and free_forever", () => {
  expect(PLAN_MAILBOXES).toEqual({ team: 2, growth: 5, business: 15 });
  expect(TRIAL_MAILBOXES).toBe(5);
  expect(mailboxLimitFor("active", "team", null)).toBe(2);
  expect(mailboxLimitFor("active", "growth", null)).toBe(5);
  expect(mailboxLimitFor("active", "business", null)).toBe(15);
  expect(mailboxLimitFor("active", "team", 4)).toBe(4);
  expect(mailboxLimitFor("trial", null, null)).toBe(5);
  expect(mailboxLimitFor("free_forever", "team", null)).toBeNull();
  expect(mailboxLimitFor(null, null, null)).toBeNull();
  expect(memberLimitFor("active", "team", null)).toBe(15);
  expect(memberLimitFor("active", "team", 25)).toBe(25);
  expect(memberLimitFor("active", "business", null)).toBeNull();
  expect(memberLimitFor("trial", null, null)).toBeNull();
  expect(memberLimitFor("free_forever", "team", null)).toBeNull();
});

test("the limit's sentence names the plan that fits, or says to contact us", () => {
  const appUrl = "https://tuesday.test/";
  expect(limitMessage("members", { plan: "team", limit: 15, appUrl }))
    .toBe("Your Team plan has room for 15 members. Growth has room for 50: see https://tuesday.test/plan.");
  expect(limitMessage("members", { plan: "team", limit: 25, appUrl }))
    .toBe("Your Team plan has room for 25 members. Growth has room for 50: see https://tuesday.test/plan.");
  expect(limitMessage("members", { plan: "growth", limit: 50, appUrl }))
    .toBe("Your Growth plan has room for 50 members. Business has no limit: see https://tuesday.test/plan.");
  expect(limitMessage("members", { plan: "business", limit: 200, appUrl })).toBe("Your Business plan has room for 200 members. Contact us to add more.");
  expect(limitMessage("mailboxes", { plan: "team", limit: 2, appUrl }))
    .toBe("Your Team plan has room for 2 mailboxes. Growth has room for 5: see https://tuesday.test/plan.");
  expect(limitMessage("mailboxes", { plan: "growth", limit: 5, appUrl }))
    .toBe("Your Growth plan has room for 5 mailboxes. Business has room for 15: see https://tuesday.test/plan.");
  expect(limitMessage("mailboxes", { plan: "business", limit: 15, appUrl })).toBe("Your Business plan has room for 15 mailboxes. Contact us to add more.");
  expect(limitMessage("mailboxes", { plan: "growth", limit: 20, appUrl })).toBe("Your Growth plan has room for 20 mailboxes. Contact us to add more.");
  expect(limitMessage("mailboxes", { plan: null, limit: 5, appUrl }))
    .toBe("Your trial has room for 5 mailboxes. Business has room for 15: see https://tuesday.test/plan.");
  expect(limitMessage("mailboxes", { plan: "team", limit: 1, appUrl })).toBe("Your Team plan has room for 1 mailbox. Growth has room for 5: see https://tuesday.test/plan.");
  expect(limitMessage("members", { plan: "team", limit: 15 })).toBe("Your Team plan has room for 15 members. Growth has room for 50.");
});

const FULL = "Your Team plan has room for 15 members. Growth has room for 50: see http://localhost:3000/plan.";

test("inviting counts members and unexpired pending invitations; a resend is still allowed", async () => {
  const team = await teamOf("cloud", 14);
  await setPlan(team.accountId, TEAM);
  const pendingEmail = `${randomUUID()}@test.local`;
  await team.invite(pendingEmail);
  await expect(team.invite()).rejects.toMatchObject({ statusCode: 403, body: { message: FULL, code: PLAN_LIMIT } });
  expect(await team.invite(pendingEmail, true)).toMatchObject({ email: pendingEmail, status: "pending" });
  // An expired invitation holds no place.
  await db.update(invitation).set({ expiresAt: new Date(Date.now() - 1000) }).where(eq(invitation.email, pendingEmail));
  expect(await team.invite()).toMatchObject({ status: "pending" });
});

test("accepting is refused once the members reach the limit, and a team already over keeps its members", async () => {
  const team = await teamOf("cloud", 14);
  await setPlan(team.accountId, TEAM);
  const late = `${randomUUID()}@test.local`;
  // Invited while there was room (the place counted then); then someone else joins by the table and fills it.
  const pending = await team.invite(late);
  await db.insert(member).values({ id: randomUUID(), organizationId: team.accountId, userId: (await insertUserRow()), role: "member", createdAt: new Date() });
  await expect(team.auth.api.acceptInvitation({ body: { invitationId: pending.id }, headers: await team.signIn(late) }))
    .rejects.toMatchObject({ statusCode: 403, body: { message: FULL, code: PLAN_LIMIT } });
  expect(await team.count()).toBe(15);

  const over = await teamOf("cloud", 20);
  await setPlan(over.accountId, TEAM);
  await expect(over.invite()).rejects.toMatchObject({ body: { code: PLAN_LIMIT } });
  expect(await over.count()).toBe(20);
}, 30_000);

test("an override of 25 lets the 16th in; a trial, free_forever, Business and plans off never refuse", async () => {
  const bigger = await teamOf("cloud", 15);
  await setPlan(bigger.accountId, { ...TEAM, memberLimit: 25 });
  await bigger.join();
  expect(await bigger.count()).toBe(16);

  const cases: [PlansMode, Row | null][] = [
    ["cloud", { status: "trial", trialEndsAt: inDays(5) }],
    ["cloud", { status: "free_forever", plan: "team" }],
    ["cloud", BUSINESS],
    ["off", TEAM],
  ];
  for (const [plans, row] of cases) {
    const team = await teamOf(plans, 16);
    if (row) await setPlan(team.accountId, row);
    await team.join();
    expect(await team.count()).toBe(17);
  }
}, 60_000);

async function insertUserRow() {
  const id = randomUUID();
  const now = new Date();
  await db.insert(user).values({ id, name: "Mate", email: `${id}@test.local`, emailVerified: true, createdAt: now, updatedAt: now });
  return id;
}

/** Calls an action the way the web app would on Tuesday Cloud, or with plans off. */
const runner = (a: TestAccount, plans: PlansMode = "cloud") => (name: string, input: unknown) =>
  runAction({ db, bus, plans, appUrl: "https://tuesday.test", mailboxes: testMailboxes }, { name, input, accountId: a.accountId, actor: a.actor }) as Promise<any>;
const connect = (run: ReturnType<typeof runner>, address: string) => run("mailboxes.connect", { address, name: "Sales", password: "app password" });

test("connecting a mailbox past the limit is refused before Google is asked; disconnecting frees a place", async () => {
  fakeMail.reset();
  const a = (await createTestAccount()).via("ui");
  await setPlan(a.accountId, TEAM);
  const run = runner(a);
  const first = await connect(run, "one@x.test");
  await connect(run, "two@x.test");
  await expect(connect(run, "three@x.test")).rejects.toMatchObject({
    code: "plan_required", details: { reason: "limit" },
    message: "Your Team plan has room for 2 mailboxes. Growth has room for 5: see https://tuesday.test/plan.",
  });
  expect(fakeMail.boxes.has("three@x.test")).toBe(false);
  await run("mailboxes.disconnect", { mailboxId: first.id });
  expect(await connect(run, "three@x.test")).toMatchObject({ address: "three@x.test" });

  await setPlan(a.accountId, { ...TEAM, mailboxLimit: 3 });
  expect(await connect(run, "four@x.test")).toMatchObject({ address: "four@x.test" });
  await expect(connect(run, "five@x.test")).rejects.toMatchObject({ code: "plan_required" });
});

test("a trial has 5 mailboxes; free_forever and plans off have no limit; another team's mailboxes don't count", async () => {
  fakeMail.reset();
  const trial = (await createTestAccount()).via("ui");
  await setPlan(trial.accountId, { status: "trial", trialEndsAt: inDays(5) });
  for (const n of [1, 2, 3, 4, 5]) await connect(runner(trial), `t${n}@x.test`);
  await expect(connect(runner(trial), "t6@x.test")).rejects.toMatchObject({
    code: "plan_required", message: "Your trial has room for 5 mailboxes. Business has room for 15: see https://tuesday.test/plan.",
  });

  for (const [plans, row] of [["cloud", { status: "free_forever", plan: "team" }], ["off", TEAM]] as const) {
    const a = (await createTestAccount()).via("ui");
    await setPlan(a.accountId, row);
    for (const n of [1, 2, 3]) await connect(runner(a, plans), `${plans}${n}@x.test`);
  }

  // Team plan with one mailbox of its own: the trial team's five don't take its second place.
  const b = (await createTestAccount()).via("ui");
  await setPlan(b.accountId, TEAM);
  await connect(runner(b), "b1@x.test");
  expect(await connect(runner(b), "b2@x.test")).toMatchObject({ address: "b2@x.test" });
}, 30_000);

test("plan.get counts the team's mailboxes and gives their limit", async () => {
  fakeMail.reset();
  const a = (await createTestAccount()).via("ui");
  const other = (await createTestAccount()).via("ui");
  await setPlan(a.accountId, TEAM);
  await setPlan(other.accountId, TEAM);
  await connect(runner(a), "mine@x.test");
  await connect(runner(other), "theirs@x.test");
  await connect(runner(other), "theirs2@x.test");
  expect(await runner(a)("plan.get", {})).toMatchObject({ members: 1, memberLimit: 15, mailboxes: 1, mailboxLimit: 2 });
  await setPlan(a.accountId, { ...TEAM, mailboxLimit: 4 });
  expect(await runner(a)("plan.get", {})).toMatchObject({ mailboxes: 1, mailboxLimit: 4 });
});
