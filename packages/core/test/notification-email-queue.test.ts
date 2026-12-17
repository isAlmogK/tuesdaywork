import { and, eq } from "drizzle-orm";
import { expect, test } from "vitest";
import { jobs } from "../src/db/schema/automations.ts";
import { notifications } from "../src/db/schema/my-work.ts";
import { queueNotificationEmails } from "../src/notification-email/queue.ts";
import { addMember, createTestAccount, db } from "./helpers.ts";

async function setup() {
  const a = await createTestAccount();
  const mate = await addMember(a.accountId);
  const ws = await a.call("workspaces.create", { name: "Ops" });
  const board = await a.call("boards.create", { workspaceId: ws.id, name: "Launch" });
  const owner = board.columns.find((c) => c.type === "people" && c.scope === "item")!;
  const assign = async (name: string, at: Date) => {
    const item = await a.call("items.create", { boardId: board.id, name, values: { [owner.id]: [mate.userId] } });
    await db.update(notifications).set({ createdAt: at }).where(eq(notifications.itemId, item.id));
    return item;
  };
  const rowsOf = () => db.select().from(notifications).where(eq(notifications.userId, mate.userId)).orderBy(notifications.createdAt);
  const jobsOf = () => db.select().from(jobs).where(and(eq(jobs.accountId, a.accountId), eq(jobs.kind, "notification_email")));
  return { a, mate, board, assign, rowsOf, jobsOf };
}
const T0 = new Date("2026-06-01T10:00:00Z");
const min = (n: number) => new Date(T0.getTime() + n * 60_000);

test("a pending row waits 10 minutes, then newer rows join the same job", async () => {
  const { a, mate, assign, rowsOf, jobsOf } = await setup();
  await assign("One", T0);
  await assign("Two", min(8));
  expect(await queueNotificationEmails(db, { accountId: a.accountId, now: min(9), mailEnabled: true })).toBe(0);
  expect(await queueNotificationEmails(db, { accountId: a.accountId, now: min(10), mailEnabled: true })).toBe(1);
  const rows = await rowsOf();
  const [job] = await jobsOf();
  expect(rows.map((r) => r.emailState)).toEqual(["queued", "queued"]);
  expect(rows.every((r) => r.emailJobId === job!.id)).toBe(true);
  expect(job!.payload).toEqual({ notificationEmail: { userId: mate.userId, notificationIds: rows.map((r) => r.id) } });
  expect(job!.idempotencyKey).toBe(`notify-email:${rows[0]!.id}`);
});

test("running the sweep twice queues one job", async () => {
  const { a, assign, jobsOf } = await setup();
  await assign("One", T0);
  await Promise.all([
    queueNotificationEmails(db, { accountId: a.accountId, now: min(10), mailEnabled: true }),
    queueNotificationEmails(db, { accountId: a.accountId, now: min(10), mailEnabled: true }),
  ]);
  expect(await jobsOf()).toHaveLength(1);
});

test("automation rows and rows without an email state are never queued", async () => {
  const { a, mate, assign, rowsOf, jobsOf } = await setup();
  const item = await assign("One", T0);
  await db.update(notifications).set({ emailState: null }).where(eq(notifications.itemId, item.id));
  await db.insert(notifications).values({ accountId: a.accountId, userId: mate.userId, kind: "automation", itemId: item.id, summary: "rule", createdAt: T0 });
  expect(await queueNotificationEmails(db, { accountId: a.accountId, now: min(20), mailEnabled: true })).toBe(0);
  expect(await jobsOf()).toEqual([]);
  expect((await rowsOf()).map((r) => r.emailState)).toEqual([null, null]);
});

test("without a mailer, due rows are skipped and nothing is queued", async () => {
  const { a, assign, rowsOf, jobsOf } = await setup();
  await assign("One", T0);
  await assign("Two", min(5));
  expect(await queueNotificationEmails(db, { accountId: a.accountId, now: min(10), mailEnabled: false })).toBe(0);
  expect((await rowsOf()).map((r) => r.emailState)).toEqual(["skipped", "pending"]);
  expect(await jobsOf()).toEqual([]);
  // The newer row is skipped by a later sweep, once it is due.
  await queueNotificationEmails(db, { accountId: a.accountId, now: min(15), mailEnabled: false });
  expect((await rowsOf()).map((r) => r.emailState)).toEqual(["skipped", "skipped"]);
});
