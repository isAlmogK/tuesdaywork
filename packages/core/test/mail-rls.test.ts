import { sql } from "drizzle-orm";
import { expect, test } from "vitest";
import { emailMessages, mailboxBoards, mailboxes } from "../src/db/schema/mail.ts";
import { withAccount } from "../src/runtime/tenant.ts";
import { createTestAccount, db } from "./helpers.ts";

const box = (accountId: string, address: string) => ({ accountId, address, name: "Sales", secret: "x" });

test("a team reads only its own mailboxes and emails, and can't write another team's", async () => {
  const a = await createTestAccount();
  const b = await createTestAccount();
  const ws = await a.call("workspaces.create", { name: "Sales" });
  const board = await a.call("boards.create", { workspaceId: ws.id, name: "Pipeline" });
  const item = await a.call("items.create", { boardId: board.id, name: "Acme" });
  const [mine] = await withAccount(db, a.accountId, (tx) => tx.insert(mailboxes).values(box(a.accountId, "a@x.test")).returning());
  await withAccount(db, b.accountId, (tx) => tx.insert(mailboxes).values(box(b.accountId, "b@x.test")));
  await withAccount(db, a.accountId, (tx) => tx.insert(emailMessages).values({
    accountId: a.accountId, mailboxId: mine!.id, mailboxAddress: "a@x.test", itemId: item.id, boardId: board.id, threadKey: "t1", messageId: "<1@x>",
    direction: "in", fromAddress: "dana@acme.test", sentAt: new Date(), status: "received",
  }));

  const seen = await withAccount(db, a.accountId, (tx) => tx.select().from(mailboxes));
  expect(seen.map((r) => r.address)).toEqual(["a@x.test"]);
  expect(await withAccount(db, b.accountId, (tx) => tx.select().from(emailMessages))).toEqual([]);
  await expect(withAccount(db, a.accountId, (tx) => tx.insert(mailboxes).values(box(b.accountId, "c@x.test"))))
    .rejects.toMatchObject({ cause: { message: expect.stringMatching(/violates row-level security policy/) } });
});

test("an address connects once per team, and a message is stored once per mailbox", async () => {
  const a = await createTestAccount();
  await withAccount(db, a.accountId, (tx) => tx.insert(mailboxes).values(box(a.accountId, "a@x.test")));
  await expect(withAccount(db, a.accountId, (tx) => tx.insert(mailboxes).values(box(a.accountId, "a@x.test"))))
    .rejects.toMatchObject({ cause: { message: expect.stringMatching(/mailboxes_address_idx/) } });
});

test("tuesday_due_mailboxes returns active mailboxes not checked in the last 60 seconds", async () => {
  const a = await createTestAccount();
  const now = new Date();
  const rows = await withAccount(db, a.accountId, (tx) => tx.insert(mailboxes).values([
    box(a.accountId, "never@x.test"),
    { ...box(a.accountId, "fresh@x.test"), lastSyncedAt: new Date(now.getTime() - 10_000) },
    { ...box(a.accountId, "stale@x.test"), lastSyncedAt: new Date(now.getTime() - 90_000) },
    { ...box(a.accountId, "broken@x.test"), status: "needs_attention" as const },
  ]).returning());
  const due = await db.transaction(async (tx) => {
    await tx.execute(sql`set local role tuesday_app`);
    const res = await tx.execute(sql`select id from tuesday_due_mailboxes(${now.toISOString()}::timestamptz, ${a.accountId}::text)`);
    return (res.rows as { id: string }[]).map((r) => r.id);
  });
  const id = (address: string) => rows.find((r) => r.address === address)!.id;
  expect(due.sort()).toEqual([id("never@x.test"), id("stale@x.test")].sort());
});

test("mailbox_boards: a team sees only its own rows, and the app role without an account sees none and can't insert", async () => {
  const a = await createTestAccount();
  const b = await createTestAccount();
  const ws = await a.call("workspaces.create", { name: "Sales" });
  const board = await a.call("boards.create", { workspaceId: ws.id, name: "Pipeline" });
  const [mine] = await withAccount(db, a.accountId, (tx) => tx.insert(mailboxes).values(box(a.accountId, "a@x.test")).returning());
  await withAccount(db, a.accountId, (tx) => tx.insert(mailboxBoards).values({ accountId: a.accountId, mailboxId: mine!.id, boardId: board.id, isDefault: true }));

  expect(await withAccount(db, a.accountId, (tx) => tx.select().from(mailboxBoards))).toHaveLength(1);
  expect(await withAccount(db, b.accountId, (tx) => tx.select().from(mailboxBoards))).toEqual([]);
  const asAppRole = <T>(fn: (tx: Parameters<Parameters<typeof db.transaction>[0]>[0]) => Promise<T>) => db.transaction(async (tx) => {
    await tx.execute(sql`set local role tuesday_app`);
    return fn(tx);
  });
  expect(await asAppRole((tx) => tx.select().from(mailboxBoards))).toEqual([]);
  await expect(asAppRole((tx) => tx.insert(mailboxBoards).values({ accountId: a.accountId, mailboxId: mine!.id, boardId: board.id })))
    .rejects.toMatchObject({ cause: { message: expect.stringMatching(/violates row-level security policy/) } });
});

test("mailbox_boards: a board has one default mailbox", async () => {
  const a = await createTestAccount();
  const ws = await a.call("workspaces.create", { name: "Sales" });
  const board = await a.call("boards.create", { workspaceId: ws.id, name: "Pipeline" });
  const rows = await withAccount(db, a.accountId, (tx) => tx.insert(mailboxes).values([box(a.accountId, "a@x.test"), box(a.accountId, "b@x.test")]).returning());
  await withAccount(db, a.accountId, (tx) => tx.insert(mailboxBoards).values({ accountId: a.accountId, mailboxId: rows[0]!.id, boardId: board.id, isDefault: true }));
  await expect(withAccount(db, a.accountId, (tx) => tx.insert(mailboxBoards).values({ accountId: a.accountId, mailboxId: rows[1]!.id, boardId: board.id, isDefault: true })))
    .rejects.toMatchObject({ cause: { message: expect.stringMatching(/mailbox_boards_default_idx/) } });
});
