import { randomUUID } from "node:crypto";
import { and, eq } from "drizzle-orm";
import { expect, test } from "vitest";
import { type RunnerDeps, runJobs } from "../src/automations/runner.ts";
import { member } from "../src/db/schema/auth.ts";
import { jobs } from "../src/db/schema/automations.ts";
import { notificationEmails, notifications } from "../src/db/schema/my-work.ts";
import type { Mailer, MailMessage } from "../src/mail/mail.ts";
import { queueNotificationEmails } from "../src/notification-email/queue.ts";
import { verifyUnsubscribe } from "../src/notification-email/token.ts";
import { addMember, bus, createTestAccount, db } from "./helpers.ts";

const SECRET = "test-unsubscribe-secret";
function fakeMail(failOn: number[] = []) {
  const sent: MailMessage[] = [];
  let calls = 0;
  const mail: Mailer = {
    async send(m) {
      const n = calls++;
      if (failOn.includes(n)) throw new Error("ECONNRESET: the SMTP server hung up");
      sent.push(m);
    },
  };
  return { sent, mail };
}
const T0 = new Date("2026-06-01T10:00:00Z");
const at = (minutes: number) => () => new Date(T0.getTime() + minutes * 60_000);

async function setup() {
  const a = await createTestAccount();
  const mate = await addMember(a.accountId);
  const ws = await a.call("workspaces.create", { name: "Ops" });
  const board = await a.call("boards.create", { workspaceId: ws.id, name: "Launch" });
  const owner = board.columns.find((c) => c.type === "people" && c.scope === "item")!;
  const assign = async (name: string) => {
    const item = await a.call("items.create", { boardId: board.id, name, values: { [owner.id]: [mate.userId] } });
    await db.update(notifications).set({ createdAt: T0 }).where(eq(notifications.itemId, item.id));
    return item;
  };
  const run = (deps: Partial<RunnerDeps>, now: () => Date) =>
    runJobs({ db, bus, appUrl: "https://t.example.com", unsubscribeSecret: SECRET, ...deps }, { accountId: a.accountId, limit: 20, deadlineMs: 10_000, now });
  const states = async () => (await db.select().from(notifications).where(eq(notifications.userId, mate.userId)).orderBy(notifications.createdAt)).map((r) => r.emailState);
  return { a, mate, board, owner, assign, run, states };
}

test("one entry sends one email with the subject, link, unsubscribe token and headers", async () => {
  const { a, mate, board, assign, run, states } = await setup();
  const item = await assign("Brief");
  const { sent, mail } = fakeMail();
  await run({ mail }, at(10));
  expect(sent).toHaveLength(1);
  expect(sent[0]).toMatchObject({ to: `${mate.userId}@test.local`, subject: "Owner assigned you Brief" });
  expect(sent[0]!.text).toContain(`https://t.example.com/boards/${board.id}?item=${item.id}`);
  const token = decodeURIComponent(sent[0]!.headers!["List-Unsubscribe"]!.match(/t=([^>]+)>/)![1]!);
  expect(verifyUnsubscribe(SECRET, token)).toEqual({ accountId: a.accountId, userId: mate.userId, kinds: ["assigned"] });
  expect(await states()).toEqual(["sent"]);
  expect(await db.select().from(notificationEmails).where(eq(notificationEmails.userId, mate.userId))).toEqual([expect.objectContaining({ count: 1 })]);
});

test("three entries send one bundled email", async () => {
  const { assign, run, states } = await setup();
  await assign("One");
  await assign("Two");
  await assign("Three");
  const { sent, mail } = fakeMail();
  await run({ mail }, at(10));
  expect(sent.map((m) => m.subject)).toEqual([expect.stringMatching(/^3 new notifications in /)]);
  expect(await states()).toEqual(["sent", "sent", "sent"]);
});

test("read, cleared and snoozed rows are skipped; with nothing left no email goes out", async () => {
  const { mate, assign, run, states } = await setup();
  const one = await assign("One");
  const two = await assign("Two");
  const three = await assign("Three");
  const { sent, mail } = fakeMail();
  await run({ mail }, at(10)); // queues and sends all three
  expect(sent).toHaveLength(1);
  // A new round: read, clear and snooze each before its job runs.
  const four = await assign("Four");
  const five = await assign("Five");
  const six = await assign("Six");
  await db.update(notifications).set({ readAt: T0 }).where(eq(notifications.itemId, four.id));
  await db.update(notifications).set({ clearedAt: T0 }).where(eq(notifications.itemId, five.id));
  await db.update(notifications).set({ snoozedUntil: new Date(T0.getTime() + 86_400_000) }).where(eq(notifications.itemId, six.id));
  await run({ mail }, at(11));
  expect(sent).toHaveLength(1);
  expect(await states()).toEqual(["sent", "sent", "sent", "skipped", "skipped", "skipped"]);
  void [one, two, three, mate];
});

test("a kind switched off in prefs is skipped", async () => {
  const { mate, assign, run, states } = await setup();
  await mate.call("prefs.update", { email: { assigned: false } });
  await assign("One");
  const { sent, mail } = fakeMail();
  await run({ mail }, at(10));
  expect(sent).toEqual([]);
  expect(await states()).toEqual(["skipped"]);
});

test("a former member is skipped", async () => {
  const { a, mate, assign, run, states } = await setup();
  await assign("One");
  await db.delete(member).where(and(eq(member.organizationId, a.accountId), eq(member.userId, mate.userId)));
  const { sent, mail } = fakeMail();
  await run({ mail }, at(10));
  expect(sent).toEqual([]);
  expect(await states()).toEqual(["skipped"]);
});

test("the 21st email in 24 hours isn't sent", async () => {
  const { a, mate, assign, run, states } = await setup();
  await db.insert(notificationEmails).values(Array.from({ length: 20 }, () => ({
    accountId: a.accountId, userId: mate.userId, jobId: randomUUID(), count: 1, sentAt: new Date(T0.getTime() - 3_600_000),
  })));
  await assign("One");
  const { sent, mail } = fakeMail();
  await run({ mail }, at(10));
  expect(sent).toEqual([]);
  expect(await states()).toEqual(["skipped"]);
});

test("an SMTP error retries; the retry sends once", async () => {
  const { a, assign, run, states } = await setup();
  await assign("One");
  const { sent, mail } = fakeMail([0]);
  expect(await run({ mail }, at(10))).toMatchObject({ retried: 1 });
  expect(await states()).toEqual(["queued"]);
  expect(await run({ mail }, at(12))).toMatchObject({ succeeded: 1 });
  expect(sent).toHaveLength(1);
  expect(await states()).toEqual(["sent"]);
  void a;
});

test("a retry after a recorded send doesn't send again", async () => {
  const { a, mate, assign, run, states } = await setup();
  await assign("One");
  // Queue the job, then record a send for it, as if an earlier attempt sent the email and crashed before marking the rows.
  await queueNotificationEmails(db, { accountId: a.accountId, now: at(10)(), mailEnabled: true });
  const [job] = await db.select().from(jobs).where(and(eq(jobs.accountId, a.accountId), eq(jobs.kind, "notification_email")));
  await db.insert(notificationEmails).values({ accountId: a.accountId, userId: mate.userId, jobId: job!.id, count: 1, sentAt: T0 });
  const { sent, mail } = fakeMail();
  await run({ mail }, at(10));
  expect(sent).toEqual([]);
  expect(await states()).toEqual(["sent"]);
});

test("a job that fails for good marks its rows skipped", async () => {
  const { assign, run, states } = await setup();
  await assign("One");
  const { sent, mail } = fakeMail([0, 1, 2, 3]);
  // Each run claims the job right when requeue's delay (1, 5, then 30 minutes) is up.
  expect(await run({ mail }, at(10))).toMatchObject({ claimed: 1, retried: 1 });
  expect(await run({ mail }, at(11))).toMatchObject({ claimed: 1, retried: 1 });
  expect(await run({ mail }, at(16))).toMatchObject({ claimed: 1, retried: 1 });
  expect(await states()).toEqual(["queued"]);
  expect(await run({ mail }, at(46))).toMatchObject({ claimed: 1, failed: 1 });
  expect(sent).toEqual([]);
  expect(await states()).toEqual(["skipped"]);
});

test("cross-account: a job only reads its own team's rows", async () => {
  const { assign, run, states } = await setup();
  await assign("One");
  const other = await setup(); // another team with its own due row
  await other.assign("Theirs");
  const { sent, mail } = fakeMail();
  await run({ mail }, at(10)); // accountId of the first team only
  expect(sent).toHaveLength(1);
  expect(await states()).toEqual(["sent"]);
  expect(await other.states()).toEqual(["pending"]);
});
