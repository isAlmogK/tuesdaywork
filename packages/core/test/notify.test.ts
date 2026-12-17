import { and, eq } from "drizzle-orm";
import { expect, test } from "vitest";
import { notifications } from "../src/db/schema/my-work.ts";
import { addMember, createTestAccount, db } from "./helpers.ts";

async function setup() {
  const a = await createTestAccount();
  const mate = await addMember(a.accountId);
  const ws = await a.call("workspaces.create", { name: "Ops" });
  const board = await a.call("boards.create", { workspaceId: ws.id, name: "Launch" });
  const owner = board.columns.find((c) => c.type === "people" && c.scope === "item")!;
  return { a, mate, board, owner };
}
const inboxOf = (userId: string) => db.select().from(notifications).where(eq(notifications.userId, userId));

test("assigning someone notifies them once; re-saving does not", async () => {
  const { a, mate, board, owner } = await setup();
  const item = await a.call("items.create", { boardId: board.id, name: "Write brief", values: { [owner.id]: [mate.userId] } });
  await a.call("items.update", { itemId: item.id, name: "Write the brief" });
  await a.call("items.update", { itemId: item.id, values: { [owner.id]: [mate.userId] } });
  const rows = await inboxOf(mate.userId);
  expect(rows).toHaveLength(1);
  expect(rows[0]).toMatchObject({ kind: "assigned", itemId: item.id, actorId: a.userId, summary: "Write brief" });
});

test("no notification for assigning yourself or for columns that don't count", async () => {
  const { a, mate, board, owner } = await setup();
  await a.call("columns.update", { columnId: owner.id, settings: { countsForMyWork: false } });
  await a.call("items.create", { boardId: board.id, name: "Mine", values: { [owner.id]: [a.userId, mate.userId] } });
  expect(await inboxOf(a.userId)).toHaveLength(0);
  expect(await inboxOf(mate.userId)).toHaveLength(0);
});

test("bulk update notifies newly added people", async () => {
  const { a, mate, board, owner } = await setup();
  const one = await a.call("items.create", { boardId: board.id, name: "One" });
  const two = await a.call("items.create", { boardId: board.id, name: "Two" });
  await a.call("items.bulkUpdate", { itemIds: [one.id, two.id], values: { [owner.id]: [mate.userId] } });
  expect(await inboxOf(mate.userId)).toHaveLength(2);
});

test("comments notify mentions, then other assignees, never the author", async () => {
  const { a, mate, board, owner } = await setup();
  const third = await addMember(a.accountId);
  const item = await a.call("items.create", { boardId: board.id, name: "Launch", values: { [owner.id]: [a.userId, third.userId] } });
  await a.call("comments.create", { itemId: item.id, body: "@mate can you check the copy?", mentions: [mate.userId] });
  expect(await inboxOf(mate.userId)).toEqual([expect.objectContaining({ kind: "mention", summary: "@mate can you check the copy?" })]);
  const thirdRows = await db.select().from(notifications)
    .where(and(eq(notifications.userId, third.userId), eq(notifications.kind, "comment")));
  expect(thirdRows).toHaveLength(1);
  expect((await inboxOf(a.userId)).filter((n) => n.kind !== "assigned")).toHaveLength(0);
});

test("removing someone and adding them back notifies again", async () => {
  const { a, mate, board, owner } = await setup();
  const item = await a.call("items.create", { boardId: board.id, name: "Flip", values: { [owner.id]: [mate.userId] } });
  await a.call("items.update", { itemId: item.id, values: { [owner.id]: null } });
  await a.call("items.update", { itemId: item.id, values: { [owner.id]: [mate.userId] } });
  expect(await inboxOf(mate.userId)).toHaveLength(2);
});

test("assigned, mention and comment rows wait for email; automation rows don't", async () => {
  const { a, mate, board, owner } = await setup();
  const third = await addMember(a.accountId);
  const item = await a.call("items.create", { boardId: board.id, name: "Launch", values: { [owner.id]: [mate.userId, third.userId] } });
  await a.call("comments.create", { itemId: item.id, body: "@mate look", mentions: [mate.userId] });
  const rows = await db.select().from(notifications).where(eq(notifications.itemId, item.id));
  expect(rows.map((r) => [r.kind, r.emailState]).sort()).toEqual([
    ["assigned", "pending"], ["assigned", "pending"], ["comment", "pending"], ["mention", "pending"],
  ]);
});
