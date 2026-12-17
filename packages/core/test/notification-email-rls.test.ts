import { randomUUID } from "node:crypto";
import { eq, sql } from "drizzle-orm";
import { expect, test } from "vitest";
import type { Tx } from "../src/db/client.ts";
import { notificationEmails, notifications } from "../src/db/schema/my-work.ts";
import { withAccount } from "../src/runtime/tenant.ts";
import { addMember, createTestAccount, db } from "./helpers.ts";

const asApp = <T>(fn: (tx: Tx) => Promise<T>) => db.transaction(async (tx) => {
  await tx.execute(sql`set local role tuesday_app`);
  return fn(tx);
});
// Far-past times keep these rows away from other files' pending rows.
const PAST = new Date("2001-01-01T00:00:00Z");

async function pendingFor() {
  const a = await createTestAccount();
  const mate = await addMember(a.accountId);
  const ws = await a.call("workspaces.create", { name: "Ops" });
  const board = await a.call("boards.create", { workspaceId: ws.id, name: "Launch" });
  const owner = board.columns.find((c) => c.type === "people" && c.scope === "item")!;
  const item = await a.call("items.create", { boardId: board.id, name: "Brief", values: { [owner.id]: [mate.userId] } });
  await db.update(notifications).set({ createdAt: PAST }).where(eq(notifications.itemId, item.id));
  return { a, mate };
}

test("notification_emails hides other teams' rows and refuses writes for them", async () => {
  const { a, mate } = await pendingFor();
  const b = await createTestAccount();
  await db.insert(notificationEmails).values({ accountId: a.accountId, userId: mate.userId, jobId: randomUUID(), count: 1 });
  expect(await withAccount(db, b.accountId, (tx) => tx.select().from(notificationEmails).where(eq(notificationEmails.accountId, a.accountId)))).toEqual([]);
  expect(await withAccount(db, a.accountId, (tx) => tx.select().from(notificationEmails).where(eq(notificationEmails.accountId, a.accountId)))).toHaveLength(1);
  await expect(withAccount(db, b.accountId, (tx) => tx.insert(notificationEmails).values({ accountId: a.accountId, userId: mate.userId, jobId: randomUUID(), count: 1 })))
    .rejects.toMatchObject({ cause: { message: expect.stringMatching(/row-level security/) } });
});

test("tuesday_due_notification_emails returns people whose oldest pending row is 10 minutes old, per team or all", async () => {
  const { a, mate } = await pendingFor();
  const due = (now: Date, accountId: string | null) => asApp(async (tx) =>
    (await tx.execute(sql`select * from tuesday_due_notification_emails(${now.toISOString()}::timestamptz, ${accountId}::text)`)).rows);
  expect(await due(new Date(PAST.getTime() + 9 * 60_000), a.accountId)).toEqual([]);
  expect(await due(new Date(PAST.getTime() + 10 * 60_000), a.accountId)).toEqual([{ account_id: a.accountId, user_id: mate.userId }]);
  expect(await due(new Date(PAST.getTime() + 10 * 60_000), null)).toContainEqual({ account_id: a.accountId, user_id: mate.userId });
});
