import { and, eq, inArray } from "drizzle-orm";
import { beforeEach, expect, test } from "vitest";
import { JOB_DROPPED, runJobs, SEND_NEEDS_PLAN } from "../src/automations/runner.ts";
import { automationRuns, automations, jobs } from "../src/db/schema/automations.ts";
import { emailMessages } from "../src/db/schema/mail.ts";
import { notifications } from "../src/db/schema/my-work.ts";
import { teamPlans } from "../src/db/schema/plans.ts";
import type { MailMessage } from "../src/mail/mail.ts";
import { queueNotificationEmails } from "../src/notification-email/queue.ts";
import { activatePlan } from "../src/plans/store.ts";
import { withAccount } from "../src/runtime/tenant.ts";
import { fakeMail, testMailboxes } from "./fake-mailbox.ts";
import { addMember, bus, createTestAccount, db, testStorage } from "./helpers.ts";

const BOX = "sales@x.test";
const DANA = { address: "dana@acme.test", name: "Dana Smith" };
const DAY = 86_400_000;
const MIN = 60_000;
beforeEach(() => fakeMail.reset());

type Row = Omit<typeof teamPlans.$inferInsert, "accountId">;
const setPlan = (accountId: string, row: Row) =>
  db.insert(teamPlans).values({ accountId, ...row }).onConflictDoUpdate({ target: teamPlans.accountId, set: row });
const TRIAL_OVER: Row = { status: "trial", trialEndsAt: new Date(Date.now() - DAY) };
const WORKING: Row = { status: "active", plan: "team", paidUntil: new Date(Date.now() + 30 * DAY) };

/**
 * A team with a board, a mailbox (its first check already run, so the cursor is set), a teammate, and a clock that only
 * moves forward. Set-up runs with plans off; `run` runs the jobs as Tuesday Cloud does.
 */
async function setup() {
  const a = (await createTestAccount()).via("ui");
  const mate = await addMember(a.accountId);
  const ws = await a.call("workspaces.create", { name: "Sales" });
  const board = await a.call("boards.create", { workspaceId: ws.id, name: "Pipeline" });
  const group = board.groups[0]!;
  const col = (type: string) => board.columns.find((c) => c.type === type && c.scope === "item")!;
  const email = await a.call("columns.create", { boardId: board.id, type: "email", title: "Company Email" });
  const acme = await a.call("items.create", { boardId: board.id, name: "Acme", values: { [email.id]: DANA.address } });
  const sent: MailMessage[] = [];
  let clock = Date.now();
  const tick = (minutes = 2) => new Date((clock += minutes * MIN));
  const deps = {
    db, bus, storage: testStorage, mailboxes: testMailboxes, appUrl: "https://tuesday.test", unsubscribeSecret: "test-unsubscribe-secret",
    mail: { send: async (m: MailMessage) => { sent.push(m); } },
  };
  const runWith = (plans: "cloud" | "off") => {
    const at = tick();
    return runJobs({ ...deps, plans }, { accountId: a.accountId, limit: 50, deadlineMs: 20_000, now: () => at });
  };
  const box = await a.call("mailboxes.connect", { address: BOX, name: "Alex", password: "p", boardId: board.id });
  await runWith("off");
  const jobsOf = () => db.select().from(jobs).where(eq(jobs.accountId, a.accountId));
  const commentsOn = async (itemId: string) => (await a.call("comments.list", { itemId })).comments.map((c) => c.body);
  const runsOf = () => db.select().from(automationRuns).where(eq(automationRuns.accountId, a.accountId));
  const notesOf = () => db.select().from(notifications).where(and(eq(notifications.accountId, a.accountId), eq(notifications.userId, mate.userId)));
  return { a, mate, board, group, col, email, acme, box, sent, tick, now: () => new Date(clock), run: () => runWith("cloud"), jobsOf, commentsOn, runsOf, notesOf };
}
type Team = Awaited<ReturnType<typeof setup>>;

/** Queues one of each kind of work through the app, with plans off: a rule's job, an email to send and a notification email. */
async function queueWork(t: Team) {
  await t.a.call("automations.create", { boardId: t.board.id, trigger: { type: "item_created" }, actions: [{ type: "post_comment", body: "Welcome" }] });
  const item = await t.a.call("items.create", { boardId: t.board.id, name: "New lead", values: { [t.col("people").id]: [t.mate.userId] } });
  await db.update(notifications).set({ createdAt: new Date(t.now().getTime() - 20 * MIN) }).where(eq(notifications.itemId, item.id));
  await queueNotificationEmails(db, { accountId: t.a.accountId, now: t.now(), mailEnabled: true });
  const email = await t.a.call("emails.send", { itemId: t.acme.id, mailboxId: t.box.id, to: [DANA.address], subject: "Hello", body: "Hi Dana" });
  return { item, email };
}

test("a stopped team's queued jobs are dropped without running; a working team's run", async () => {
  const stopped = await setup();
  const working = await setup();
  const work = { stopped: await queueWork(stopped), working: await queueWork(working) };
  await setPlan(stopped.a.accountId, TRIAL_OVER);
  await setPlan(working.a.accountId, WORKING);

  const result = await stopped.run();
  expect(result).toMatchObject({ succeeded: 0, failed: 0, retried: 0 });
  expect(result.skipped).toBe(result.claimed);
  const dropped = (await stopped.jobsOf()).filter((j) => j.lastError === JOB_DROPPED);
  expect(dropped.map((j) => j.kind).sort()).toEqual(["automation", "mailbox_send", "notification_email"]);
  expect((await stopped.jobsOf()).filter((j) => j.status === "queued" || j.status === "running")).toEqual([]);
  expect(dropped.every((j) => j.status === "failed")).toBe(true);
  expect(await stopped.runsOf()).toEqual([]);
  expect(await stopped.commentsOn(work.stopped.item.id)).toEqual([]);
  const [message] = await withAccount(db, stopped.a.accountId, (tx) => tx.select().from(emailMessages).where(eq(emailMessages.id, work.stopped.email.id)));
  expect(message).toMatchObject({ status: "failed", error: SEND_NEEDS_PLAN });
  expect((await stopped.notesOf()).map((n) => n.emailState)).toEqual(["skipped"]);
  expect(stopped.sent).toEqual([]);
  // Nothing is left to run later.
  expect(await stopped.run()).toMatchObject({ claimed: 0 });

  expect(await working.run()).toMatchObject({ failed: 0 });
  expect(await working.commentsOn(work.working.item.id)).toEqual(["Welcome"]);
  const [out] = await withAccount(db, working.a.accountId, (tx) => tx.select().from(emailMessages).where(eq(emailMessages.id, work.working.email.id)));
  expect(out!.status).toBe("sent");
  // The assignment's email went out (the rule's comment adds a newer entry, still waiting).
  expect((await working.notesOf()).map((n) => n.emailState)).toContain("sent");
  expect(working.sent).toHaveLength(1);
});

test("a stopped team's clocks move but queue nothing, and paying again releases no backlog", async () => {
  const t = await setup();
  const due = t.board.columns.find((c) => c.title === "Due date" && c.scope === "item")!;
  const schedule = await t.a.call("automations.create", {
    boardId: t.board.id, trigger: { type: "schedule", every: "hours", hours: 1 }, actions: [{ type: "create_item", groupId: t.group.id, name: "Hourly" }],
  });
  const dated = await t.a.call("automations.create", {
    boardId: t.board.id, trigger: { type: "date_arrives", columnId: due.id, offsetDays: 0, time: "09:00" }, actions: [{ type: "post_comment", body: "Due today" }],
  });
  const yesterday = new Date(t.now().getTime() - DAY).toISOString().slice(0, 10);
  const item = await t.a.call("items.create", { boardId: t.board.id, name: "Renewal", values: { [due.id]: { date: yesterday }, [t.col("people").id]: [t.mate.userId] } });
  await db.update(automations).set({ nextRunAt: new Date(t.now().getTime() - 5 * MIN) }).where(eq(automations.id, schedule.id));
  await db.update(automations).set({ checkedUntil: new Date(t.now().getTime() - 3 * DAY) }).where(eq(automations.id, dated.id));
  await db.update(notifications).set({ createdAt: new Date(t.now().getTime() - 20 * MIN) }).where(eq(notifications.itemId, item.id));
  await setPlan(t.a.accountId, TRIAL_OVER);
  fakeMail.deliver(BOX, { from: DANA, subject: "While locked" });

  const before = (await t.jobsOf()).length;
  await t.run();
  const after = await t.jobsOf();
  expect(after).toHaveLength(before);
  expect(after.some((j) => j.kind === "mailbox_sync" && j.status === "queued")).toBe(false);
  const rules = await db.select().from(automations).where(inArray(automations.id, [schedule.id, dated.id]));
  const byId = new Map(rules.map((r) => [r.id, r]));
  expect(byId.get(schedule.id)!.nextRunAt!.getTime()).toBeGreaterThan(t.now().getTime());
  expect(byId.get(dated.id)!.checkedUntil!.getTime()).toBe(t.now().getTime());
  expect((await t.notesOf()).map((n) => n.emailState)).toEqual(["skipped"]);

  await activatePlan(db, { accountId: t.a.accountId, plan: "team", until: new Date(t.now().getTime() + 30 * DAY), now: t.now() });
  await t.run();
  await t.run();
  expect((await t.a.call("items.list", { boardId: t.board.id })).items.map((i) => i.name).sort()).toEqual(["Acme", "Renewal"]);
  expect(await t.commentsOn(item.id)).toEqual([]);
  expect(t.sent).toEqual([]);
  // The mail that came meanwhile is read now that the team works again.
  const stored = await withAccount(db, t.a.accountId, (tx) => tx.select().from(emailMessages));
  expect(stored.map((m) => m.subject)).toContain("While locked");

  // A new change works.
  await t.a.call("automations.create", { boardId: t.board.id, trigger: { type: "item_created" }, actions: [{ type: "post_comment", body: "Hi" }] });
  const fresh = await t.a.call("items.create", { boardId: t.board.id, name: "Fresh" });
  await t.run();
  expect(await t.commentsOn(fresh.id)).toEqual(["Hi"]);
});

test("mail received before the team works again is stored but starts no rules; later mail does", async () => {
  const t = await setup();
  await t.a.call("automations.create", { boardId: t.board.id, trigger: { type: "email_received" }, actions: [{ type: "post_comment", body: "Reply: {email.subject}" }] } as never);
  await t.a.call("automations.create", { boardId: t.board.id, trigger: { type: "email_from_unknown" }, actions: [{ type: "create_item", groupId: t.group.id, name: "{sender.email}", values: { [t.email.id]: "{sender.email}" } }] } as never);
  await setPlan(t.a.accountId, TRIAL_OVER);
  const old = new Date(t.now().getTime() - 60 * MIN).toISOString();
  fakeMail.deliver(BOX, { from: DANA, subject: "Old reply", date: old });
  fakeMail.deliver(BOX, { from: { address: "old@newco.test", name: "" }, subject: "Old hello", date: old });
  await t.run();
  await activatePlan(db, { accountId: t.a.accountId, plan: "team", until: new Date(t.now().getTime() + 30 * DAY), now: t.now() });
  await t.run();
  await t.run();
  const stored = await withAccount(db, t.a.accountId, (tx) => tx.select().from(emailMessages));
  expect(stored.map((m) => m.subject)).toEqual(["Old reply"]);
  expect(stored[0]!.label).not.toBeNull();
  expect(await t.commentsOn(t.acme.id)).toEqual([]);
  expect(await t.runsOf()).toEqual([]);

  const fresh = new Date(t.now().getTime() + MIN).toISOString();
  fakeMail.deliver(BOX, { from: DANA, subject: "New reply", date: fresh });
  fakeMail.deliver(BOX, { from: { address: "new@newco.test", name: "" }, subject: "New hello", date: fresh });
  await t.run();
  await t.run();
  expect(await t.commentsOn(t.acme.id)).toEqual(["Reply: New reply"]);
  expect((await t.a.call("items.list", { boardId: t.board.id })).items.map((i) => i.name).sort()).toEqual(["Acme", "new@newco.test"]);
});

test("with plans off, a stopped row changes nothing in the runner", async () => {
  const t = await setup();
  const work = await queueWork(t);
  await setPlan(t.a.accountId, TRIAL_OVER);
  const at = t.tick();
  await runJobs({ db, bus, storage: testStorage, mailboxes: testMailboxes }, { accountId: t.a.accountId, limit: 50, deadlineMs: 20_000, now: () => at });
  expect(await t.commentsOn(work.item.id)).toEqual(["Welcome"]);
  expect((await t.jobsOf()).some((j) => j.lastError === JOB_DROPPED)).toBe(false);
});
