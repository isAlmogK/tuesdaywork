import { expect, test } from "vitest";
import { addMember, createTestAccount } from "./helpers.ts";

async function setup() {
  const a = await createTestAccount();
  const ws = await a.call("workspaces.create", { name: "Ops" });
  const board = await a.call("boards.create", { workspaceId: ws.id, name: "Launch" });
  const item = await a.call("items.create", { boardId: board.id, name: "Original" });
  return { a, board, item };
}

test("comments with mentions of teammates", async () => {
  const { a, item } = await setup();
  const mate = await addMember(a.accountId);
  await a.call("comments.create", { itemId: item.id, body: "Can you check?", mentions: [mate.userId] });
  const list = await a.call("comments.list", { itemId: item.id });
  expect(list.comments).toEqual([expect.objectContaining({ body: "Can you check?", mentions: [mate.userId], authorId: a.userId })]);
  const outsider = await createTestAccount();
  await expect(a.call("comments.create", { itemId: item.id, body: "x", mentions: [outsider.userId] })).rejects.toMatchObject({ code: "invalid" });
});

test("undo an item rename restores the old name", async () => {
  const { a, item } = await setup();
  await a.call("items.update", { itemId: item.id, name: "Renamed" });
  const { entries } = await a.call("activity.list", { targetId: item.id });
  expect(entries[0]!.action).toBe("items.update");
  await a.call("activity.undo", { activityId: entries[0]!.id });
  expect((await a.call("items.get", { itemId: item.id })).name).toBe("Original");
  await expect(a.call("activity.undo", { activityId: entries[0]!.id })).rejects.toMatchObject({ code: "conflict" });
});

test("undo a delete brings the item back", async () => {
  const { a, item } = await setup();
  await a.call("items.delete", { itemId: item.id });
  const { entries } = await a.call("activity.list", { targetId: item.id });
  await a.call("activity.undo", { activityId: entries[0]!.id });
  expect((await a.call("items.get", { itemId: item.id })).id).toBe(item.id);
});

test("cannot undo actions that are not undoable", async () => {
  const { a, item } = await setup();
  const { entries } = await a.call("activity.list", { targetId: item.id });
  const created = entries.find((e) => e.action === "items.create")!;
  await expect(a.call("activity.undo", { activityId: created.id })).rejects.toMatchObject({ code: "conflict" });
});

test("cross-account: activity and comments are not visible or undoable", async () => {
  const { a, item } = await setup();
  await a.call("items.update", { itemId: item.id, name: "Renamed" });
  const { entries } = await a.call("activity.list", { targetId: item.id });
  const b = await createTestAccount();
  expect((await b.call("activity.list", { targetId: item.id })).entries).toHaveLength(0);
  await expect(b.call("activity.undo", { activityId: entries[0]!.id })).rejects.toMatchObject({ code: "not_found" });
  await expect(b.call("comments.list", { itemId: item.id })).rejects.toMatchObject({ code: "not_found" });
});

const undoOf = async (a: Awaited<ReturnType<typeof setup>>["a"], targetId: string, action: string) => {
  const { entries } = await a.call("activity.list", { targetId });
  return entries.find((e) => e.action === action && !e.undoneAt)!;
};

test("undo a board delete brings the board back", async () => {
  const { a, board } = await setup();
  await a.call("boards.delete", { boardId: board.id });
  await a.call("activity.undo", { activityId: (await undoOf(a, board.id, "boards.delete")).id });
  expect((await a.call("boards.get", { boardId: board.id })).id).toBe(board.id);
});

test("undo a move puts the item back in its old group", async () => {
  const { a, board, item } = await setup();
  const g2 = await a.call("groups.create", { boardId: board.id, name: "Later" });
  await a.call("items.move", { itemId: item.id, groupId: g2.id });
  await a.call("activity.undo", { activityId: (await undoOf(a, item.id, "items.move")).id });
  expect((await a.call("items.get", { itemId: item.id })).groupId).toBe(board.groups[0]!.id);
});

test("undo of a move fails with conflict when the old group is gone, and stays undoable", async () => {
  const { a, board, item } = await setup();
  const g2 = await a.call("groups.create", { boardId: board.id, name: "Later" });
  await a.call("items.move", { itemId: item.id, groupId: g2.id });
  await a.call("groups.delete", { groupId: board.groups[0]!.id });
  const entry = await undoOf(a, item.id, "items.move");
  await expect(a.call("activity.undo", { activityId: entry.id })).rejects.toMatchObject({ code: "conflict" });
  const { entries } = await a.call("activity.list", { targetId: item.id });
  expect(entries.find((e) => e.id === entry.id)!.undoneAt).toBeNull();
});

test("undo fails with conflict when the target no longer exists", async () => {
  const { a, board, item } = await setup();
  await a.call("items.update", { itemId: item.id, name: "Renamed" });
  await a.call("items.delete", { itemId: item.id });
  await a.call("boards.delete", { boardId: board.id });
  const update = await undoOf(a, item.id, "items.update");
  const del = await undoOf(a, item.id, "items.delete");
  const boardDel = await undoOf(a, board.id, "boards.delete");
  await a.call("workspaces.delete", { workspaceId: board.workspaceId });
  for (const entry of [update, del, boardDel]) {
    await expect(a.call("activity.undo", { activityId: entry.id })).rejects.toMatchObject({ code: "conflict" });
  }
});
