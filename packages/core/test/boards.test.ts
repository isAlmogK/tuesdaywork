import { expect, test } from "vitest";
import { createTestAccount } from "./helpers.ts";

async function setup() {
  const a = await createTestAccount();
  const ws = await a.call("workspaces.create", { name: "Ops" });
  return { a, ws };
}

test("boards.create puts a board last in its parent, after the folders and boards there", async () => {
  const { a, ws } = await setup();
  const first = await a.call("boards.create", { workspaceId: ws.id, name: "First" });
  const folder = await a.call("folders.create", { workspaceId: ws.id, name: "Plans" });
  const second = await a.call("boards.create", { workspaceId: ws.id, name: "Second" });
  expect(first).toMatchObject({ folderId: null, position: 1 });
  expect(folder.position).toBe(2);
  expect(second).toMatchObject({ folderId: null, position: 3 });

  const inside = await a.call("boards.create", { workspaceId: ws.id, name: "Inside", folderId: folder.id });
  expect(inside).toMatchObject({ folderId: folder.id, position: 1 });
  const sub = await a.call("folders.create", { workspaceId: ws.id, name: "Sub", parentId: folder.id });
  expect(sub.position).toBe(2);
});

test("boards.create refuses a folder in another workspace", async () => {
  const { a, ws } = await setup();
  const other = await a.call("workspaces.create", { name: "Other" });
  const folder = await a.call("folders.create", { workspaceId: other.id, name: "Elsewhere" });
  await expect(a.call("boards.create", { workspaceId: ws.id, name: "x", folderId: folder.id })).rejects.toMatchObject({ code: "invalid" });
});

test("boards.update moves a board into a folder and back, and reorders it", async () => {
  const { a, ws } = await setup();
  const one = await a.call("boards.create", { workspaceId: ws.id, name: "One" });
  const two = await a.call("boards.create", { workspaceId: ws.id, name: "Two" });
  const folder = await a.call("folders.create", { workspaceId: ws.id, name: "Plans" });
  await a.call("boards.create", { workspaceId: ws.id, name: "Already in", folderId: folder.id });

  const moved = await a.call("boards.update", { boardId: one.id, folderId: folder.id });
  expect(moved).toMatchObject({ folderId: folder.id, position: 2 });
  expect(await a.call("boards.update", { boardId: one.id, folderId: null, position: 0.5 })).toMatchObject({ folderId: null, position: 0.5 });
  expect((await a.call("boards.list", { workspaceId: ws.id })).boards.filter((b) => b.folderId === null).map((b) => b.name)).toEqual(["One", "Two"]);
  await a.call("boards.update", { boardId: two.id, position: 0.25 });
  expect((await a.call("boards.list", { workspaceId: ws.id })).boards.filter((b) => b.folderId === null).map((b) => b.name)).toEqual(["Two", "One"]);
  // A rename keeps the place.
  expect(await a.call("boards.update", { boardId: two.id, name: "Second" })).toMatchObject({ folderId: null, position: 0.25 });
});

test("boards.update refuses another workspace's folder (invalid) and another account's (not_found)", async () => {
  const { a, ws } = await setup();
  const board = await a.call("boards.create", { workspaceId: ws.id, name: "Launch" });
  const other = await a.call("workspaces.create", { name: "Other" });
  const elsewhere = await a.call("folders.create", { workspaceId: other.id, name: "Elsewhere" });
  await expect(a.call("boards.update", { boardId: board.id, folderId: elsewhere.id })).rejects.toMatchObject({ code: "invalid" });

  const b = await createTestAccount();
  const theirWs = await b.call("workspaces.create", { name: "Theirs" });
  const theirs = await b.call("folders.create", { workspaceId: theirWs.id, name: "Theirs" });
  await expect(a.call("boards.update", { boardId: board.id, folderId: theirs.id })).rejects.toMatchObject({ code: "not_found" });
  await expect(a.call("boards.create", { workspaceId: ws.id, name: "x", folderId: theirs.id })).rejects.toMatchObject({ code: "not_found" });
  await expect(b.call("boards.update", { boardId: board.id, position: 9 })).rejects.toMatchObject({ code: "not_found" });
});

test("boards.list returns folderId and position, in position order", async () => {
  const { a, ws } = await setup();
  const one = await a.call("boards.create", { workspaceId: ws.id, name: "One" });
  await a.call("boards.create", { workspaceId: ws.id, name: "Two" });
  await a.call("boards.create", { workspaceId: ws.id, name: "Three" });
  await a.call("boards.update", { boardId: one.id, position: 10 });
  const { boards } = await a.call("boards.list", { workspaceId: ws.id });
  expect(boards.map((b) => [b.name, b.folderId, b.position])).toEqual([["Two", null, 2], ["Three", null, 3], ["One", null, 10]]);
});

test("boards start with no added views; boards.update sets them, deduped, in tab order, and logs before/after", async () => {
  const { a, ws } = await setup();
  const board = await a.call("boards.create", { workspaceId: ws.id, name: "Launch" });
  expect(board.views).toEqual([]);
  expect((await a.call("boards.get", { boardId: board.id })).views).toEqual([]);

  const added = await a.call("boards.update", { boardId: board.id, views: ["timeline", "calendar", "calendar"] });
  expect(added.views).toEqual(["calendar", "timeline"]);
  expect((await a.call("boards.get", { boardId: board.id })).views).toEqual(["calendar", "timeline"]);
  expect((await a.call("boards.list", { workspaceId: ws.id })).boards[0]!.views).toEqual(["calendar", "timeline"]);
  // Other changes keep the views; removing one is an update without it.
  expect((await a.call("boards.update", { boardId: board.id, name: "Launch plan" })).views).toEqual(["calendar", "timeline"]);
  expect((await a.call("boards.update", { boardId: board.id, views: ["timeline"] })).views).toEqual(["timeline"]);

  const { entries } = await a.call("activity.list", { targetId: board.id });
  const logged = entries.filter((e) => e.action === "boards.update").map((e) => [e.before?.views, e.after?.views]);
  expect(logged).toContainEqual([[], ["calendar", "timeline"]]);
  expect(logged).toContainEqual([["calendar", "timeline"], ["timeline"]]);
});

test("boards.update refuses unknown views, and another account's board is not_found", async () => {
  const { a, ws } = await setup();
  const board = await a.call("boards.create", { workspaceId: ws.id, name: "Launch" });
  await expect(a.call("boards.update", { boardId: board.id, views: ["gantt"] } as never)).rejects.toMatchObject({ code: "invalid" });
  await expect(a.call("boards.update", { boardId: board.id, views: ["table"] } as never)).rejects.toMatchObject({ code: "invalid" });

  const b = await createTestAccount();
  await expect(b.call("boards.update", { boardId: board.id, views: ["calendar"] })).rejects.toMatchObject({ code: "not_found" });
  expect((await a.call("boards.get", { boardId: board.id })).views).toEqual([]);
});
