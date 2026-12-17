import { eq } from "drizzle-orm";
import { expect, test } from "vitest";
import { docs, folders } from "../src/db/schema/docs.ts";
import { boards, items } from "../src/db/schema/work.ts";
import { addMember, createTestAccount, db } from "./helpers.ts";

async function setup() {
  const a = await createTestAccount();
  const ws = await a.call("workspaces.create", { name: "Ops" });
  return { a, ws };
}

test("folders nest three levels deep", async () => {
  const { a, ws } = await setup();
  const one = await a.call("folders.create", { workspaceId: ws.id, name: "Plans" });
  const two = await a.call("folders.create", { workspaceId: ws.id, name: "Q1", parentId: one.id });
  const three = await a.call("folders.create", { workspaceId: ws.id, name: "Week 1", parentId: two.id });
  expect(three).toMatchObject({ workspaceId: ws.id, parentId: two.id, name: "Week 1", position: 1 });
  await expect(a.call("folders.create", { workspaceId: ws.id, name: "Too deep", parentId: three.id })).rejects.toMatchObject({ code: "invalid", message: expect.stringMatching(/at most 3 levels/) });
  const second = await a.call("folders.create", { workspaceId: ws.id, name: "Notes" });
  expect(second.position).toBe(2);
  expect((await a.call("folders.list", { workspaceId: ws.id })).folders.map((f) => f.name)).toEqual(["Plans", "Q1", "Week 1", "Notes"]);
});

test("rename and move, but never into its own subtree or deeper than 3", async () => {
  const { a, ws } = await setup();
  const one = await a.call("folders.create", { workspaceId: ws.id, name: "Plans" });
  const two = await a.call("folders.create", { workspaceId: ws.id, name: "Q1", parentId: one.id });
  const other = await a.call("folders.create", { workspaceId: ws.id, name: "Other" });
  const otherChild = await a.call("folders.create", { workspaceId: ws.id, name: "Child", parentId: other.id });
  const deep = await a.call("folders.create", { workspaceId: ws.id, name: "Deep", parentId: otherChild.id });

  expect(await a.call("folders.update", { folderId: two.id, name: "Q2" })).toMatchObject({ name: "Q2", parentId: one.id });
  await expect(a.call("folders.update", { folderId: one.id, parentId: one.id })).rejects.toMatchObject({ code: "invalid", message: expect.stringMatching(/into itself/) });
  await expect(a.call("folders.update", { folderId: one.id, parentId: two.id })).rejects.toMatchObject({ code: "invalid", message: expect.stringMatching(/own subfolder/) });
  // one has a child, so under deep (depth 3) it would reach depth 5.
  await expect(a.call("folders.update", { folderId: one.id, parentId: deep.id })).rejects.toMatchObject({ code: "invalid", message: expect.stringMatching(/at most 3 levels/) });
  expect(await a.call("folders.update", { folderId: two.id, parentId: null })).toMatchObject({ parentId: null });
});

test("deleting a folder that isn't empty needs recursive, and undo restores everything it deleted", async () => {
  const { a, ws } = await setup();
  const one = await a.call("folders.create", { workspaceId: ws.id, name: "Plans" });
  const two = await a.call("folders.create", { workspaceId: ws.id, name: "Q1", parentId: one.id });
  const [doc] = await db.insert(docs).values({ accountId: a.accountId, workspaceId: ws.id, folderId: two.id, title: "Brief" }).returning();

  await expect(a.call("folders.delete", { folderId: one.id })).rejects.toMatchObject({ code: "conflict", message: expect.stringMatching(/recursive: true/) });
  await a.call("folders.delete", { folderId: one.id, recursive: true });
  expect((await a.call("folders.list", { workspaceId: ws.id })).folders).toEqual([]);

  const { entries } = await a.call("activity.list", { targetId: one.id });
  const entry = entries.find((e) => e.action === "folders.delete")!;
  expect(entry.after).toMatchObject({ folderIds: expect.arrayContaining([one.id, two.id]), docIds: [doc!.id] });
  await a.call("activity.undo", { activityId: entry.id });
  expect((await a.call("folders.list", { workspaceId: ws.id })).folders.map((f) => f.name)).toEqual(["Plans", "Q1"]);
  const [restored] = await db.select().from(docs).where(eq(docs.id, doc!.id));
  expect(restored!.deletedAt).toBeNull();

  const empty = await a.call("folders.create", { workspaceId: ws.id, name: "Empty" });
  expect(await a.call("folders.delete", { folderId: empty.id })).toEqual({ deleted: true });
});

test("folders.update reorders a folder among the boards in its parent", async () => {
  const { a, ws } = await setup();
  const board = await a.call("boards.create", { workspaceId: ws.id, name: "Launch" });
  const folder = await a.call("folders.create", { workspaceId: ws.id, name: "Plans" });
  expect(folder.position).toBe(2);
  expect(await a.call("folders.update", { folderId: folder.id, position: board.position - 0.5 })).toMatchObject({ position: 0.5 });
  const sub = await a.call("folders.create", { workspaceId: ws.id, name: "Sub" });
  await a.call("boards.create", { workspaceId: ws.id, name: "Inside", folderId: folder.id });
  // Moving into a folder without a position puts it last there, after the board.
  expect(await a.call("folders.update", { folderId: sub.id, parentId: folder.id })).toMatchObject({ parentId: folder.id, position: 2 });
});

test("folders.delete refuses a folder with boards unless recursive, and undo restores them", async () => {
  const { a, ws } = await setup();
  const one = await a.call("folders.create", { workspaceId: ws.id, name: "Plans" });
  const two = await a.call("folders.create", { workspaceId: ws.id, name: "Q1", parentId: one.id });
  const top = await a.call("boards.create", { workspaceId: ws.id, name: "Top", folderId: one.id });
  const deep = await a.call("boards.create", { workspaceId: ws.id, name: "Deep", folderId: two.id });
  const outside = await a.call("boards.create", { workspaceId: ws.id, name: "Outside" });
  const lone = await a.call("folders.create", { workspaceId: ws.id, name: "Lone" });
  await a.call("boards.create", { workspaceId: ws.id, name: "In lone", folderId: lone.id });

  await expect(a.call("folders.delete", { folderId: lone.id })).rejects.toMatchObject({ code: "conflict", message: expect.stringMatching(/1 boards/) });
  await a.call("folders.delete", { folderId: one.id, recursive: true });
  expect((await a.call("boards.list", { workspaceId: ws.id })).boards.map((b) => b.name).sort()).toEqual(["In lone", "Outside"]);
  await expect(a.call("boards.get", { boardId: deep.id })).rejects.toMatchObject({ code: "not_found" });

  const { entries } = await a.call("activity.list", { targetId: one.id });
  const entry = entries.find((e) => e.action === "folders.delete")!;
  expect(entry.after).toMatchObject({ boardIds: expect.arrayContaining([top.id, deep.id]) });
  expect(entry.after!.boardIds).not.toContain(outside.id);
  await a.call("activity.undo", { activityId: entry.id });
  const restored = (await a.call("boards.list", { workspaceId: ws.id })).boards;
  expect(restored.find((b) => b.id === top.id)).toMatchObject({ folderId: one.id });
  expect(restored.find((b) => b.id === deep.id)).toMatchObject({ folderId: two.id });
});

test("undoing a board's delete after its folder is gone brings it back at the top", async () => {
  const { a, ws } = await setup();
  const folder = await a.call("folders.create", { workspaceId: ws.id, name: "Plans" });
  const board = await a.call("boards.create", { workspaceId: ws.id, name: "Launch", folderId: folder.id });
  await a.call("boards.delete", { boardId: board.id });
  await a.call("folders.delete", { folderId: folder.id });
  const { entries } = await a.call("activity.list", { targetId: board.id });
  await a.call("activity.undo", { activityId: entries.find((e) => e.action === "boards.delete")!.id });
  expect((await a.call("boards.list", { workspaceId: ws.id })).boards).toEqual([expect.objectContaining({ id: board.id, folderId: null })]);
});

test("a cycle in the folder tree (bad data) can't hang folders.delete or folders.update", async () => {
  const { a, ws } = await setup();
  const one = await a.call("folders.create", { workspaceId: ws.id, name: "One" });
  const two = await a.call("folders.create", { workspaceId: ws.id, name: "Two", parentId: one.id });
  const top = await a.call("folders.create", { workspaceId: ws.id, name: "Top" });
  await db.update(folders).set({ parentId: two.id }).where(eq(folders.id, one.id)); // one -> two -> one
  await expect(a.call("folders.delete", { folderId: two.id })).rejects.toMatchObject({ code: "conflict", message: expect.stringMatching(/has 1 subfolders/) });
  expect(await a.call("folders.update", { folderId: one.id, parentId: top.id })).toMatchObject({ parentId: top.id });
  expect(await a.call("folders.delete", { folderId: top.id, recursive: true })).toEqual({ deleted: true });
  expect((await a.call("folders.list", { workspaceId: ws.id })).folders).toEqual([]);
});

test("folders.get lists the folder's boards in order, with item counts and when they last changed", async () => {
  const { a, ws } = await setup();
  const folder = await a.call("folders.create", { workspaceId: ws.id, name: "Plans" });
  const first = await a.call("boards.create", { workspaceId: ws.id, name: "Launch", folderId: folder.id, icon: "rocket", color: "green" });
  const second = await a.call("boards.create", { workspaceId: ws.id, name: "Hiring", folderId: folder.id });
  const gone = await a.call("boards.create", { workspaceId: ws.id, name: "Old", folderId: folder.id });
  await a.call("boards.create", { workspaceId: ws.id, name: "Outside" });
  await a.call("boards.update", { boardId: second.id, position: first.position - 1 });
  await a.call("boards.delete", { boardId: gone.id });

  const parent = await a.call("items.create", { boardId: first.id, name: "Write spec" });
  await a.call("items.create", { boardId: first.id, parentId: parent.id, name: "Outline" });
  await a.call("items.create", { boardId: first.id, name: "Ship" });
  const dropped = await a.call("items.create", { boardId: first.id, name: "Dropped" });
  await a.call("items.delete", { itemId: dropped.id });
  const later = new Date(Date.now() + 60_000);
  await db.update(items).set({ updatedAt: later }).where(eq(items.id, parent.id));
  const [secondRow] = await db.select().from(boards).where(eq(boards.id, second.id));

  const { boards: listed } = await a.call("folders.get", { folderId: folder.id });
  expect(listed.map(({ status, overdue, ...rest }) => ({ ...rest, hasStatus: status !== null, overdue }))).toEqual([
    { id: second.id, name: "Hiring", icon: second.icon, color: second.color, itemCount: 0, updatedAt: secondRow!.updatedAt.toISOString(), hasStatus: true, overdue: 0, done: 0, stuck: 0, dueThisWeek: 0 },
    { id: first.id, name: "Launch", icon: "rocket", color: "green", itemCount: 2, updatedAt: later.toISOString(), hasStatus: true, overdue: 0, done: 0, stuck: 0, dueThisWeek: 0 },
  ]);

  const b = await createTestAccount();
  await expect(b.call("folders.get", { folderId: folder.id })).rejects.toMatchObject({ code: "not_found" });
});

test("members can manage folders", async () => {
  const { a, ws } = await setup();
  const mate = await addMember(a.accountId);
  const f = await mate.call("folders.create", { workspaceId: ws.id, name: "Mine" });
  await mate.call("folders.update", { folderId: f.id, name: "Ours" });
  await mate.call("folders.delete", { folderId: f.id });
});

test("cross-account: another account's workspaces and folders are not found", async () => {
  const { a, ws } = await setup();
  const f = await a.call("folders.create", { workspaceId: ws.id, name: "Plans" });
  const b = await createTestAccount();
  const theirs = await b.call("workspaces.create", { name: "Theirs" });
  await expect(b.call("folders.create", { workspaceId: ws.id, name: "x" })).rejects.toMatchObject({ code: "not_found" });
  await expect(b.call("folders.create", { workspaceId: theirs.id, name: "x", parentId: f.id })).rejects.toMatchObject({ code: "not_found" });
  await expect(b.call("folders.update", { folderId: f.id, name: "x" })).rejects.toMatchObject({ code: "not_found" });
  await expect(b.call("folders.delete", { folderId: f.id, recursive: true })).rejects.toMatchObject({ code: "not_found" });
  await expect(b.call("folders.list", { workspaceId: ws.id })).rejects.toMatchObject({ code: "not_found" });
});

test("a folder has an icon and a colour: folder and gray by default, from the curated lists", async () => {
  const { a, ws } = await setup();
  const plain = await a.call("folders.create", { workspaceId: ws.id, name: "Plans" });
  expect(plain).toMatchObject({ icon: "folder", color: "gray" });
  const sales = await a.call("folders.create", { workspaceId: ws.id, name: "Sales", icon: "handshake", color: "lime" });
  expect(sales).toMatchObject({ icon: "handshake", color: "lime" });

  expect(await a.call("folders.update", { folderId: plain.id, color: "violet" })).toMatchObject({ name: "Plans", icon: "folder", color: "violet" });
  expect(await a.call("folders.update", { folderId: plain.id, icon: "rocket" })).toMatchObject({ icon: "rocket", color: "violet" });
  await expect(a.call("folders.create", { workspaceId: ws.id, name: "x", icon: "home" as never })).rejects.toMatchObject({ code: "invalid" });
  await expect(a.call("folders.update", { folderId: plain.id, color: "chartreuse" as never })).rejects.toMatchObject({ code: "invalid" });

  expect((await a.call("folders.list", { workspaceId: ws.id })).folders.map((f) => [f.name, f.icon, f.color]))
    .toEqual([["Plans", "rocket", "violet"], ["Sales", "handshake", "lime"]]);
  const child = await a.call("folders.create", { workspaceId: ws.id, name: "Leads", parentId: sales.id, color: "amber" });
  const got = await a.call("folders.get", { folderId: sales.id });
  expect(got.folder).toMatchObject({ icon: "handshake", color: "lime" });
  expect(got.folders).toEqual([expect.objectContaining({ id: child.id, icon: "folder", color: "amber" })]);

  const { entries } = await a.call("activity.list", { targetId: plain.id });
  expect(entries.find((e) => e.action === "folders.update" && (e.after as { icon?: string }).icon === "rocket")).toMatchObject({
    before: expect.objectContaining({ icon: "folder" }),
  });
});

test("cross-account: another account can't change a folder's look", async () => {
  const { a, ws } = await setup();
  const f = await a.call("folders.create", { workspaceId: ws.id, name: "Plans", color: "rose" });
  const b = await createTestAccount();
  await expect(b.call("folders.update", { folderId: f.id, icon: "rocket", color: "sky" })).rejects.toMatchObject({ code: "not_found" });
  await expect(b.call("folders.get", { folderId: f.id })).rejects.toMatchObject({ code: "not_found" });
  expect((await a.call("folders.get", { folderId: f.id })).folder).toMatchObject({ icon: "folder", color: "rose" });
});
