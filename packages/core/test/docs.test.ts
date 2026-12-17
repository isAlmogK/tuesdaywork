import { expect, test } from "vitest";
import { addMember, createTestAccount } from "./helpers.ts";

async function setup() {
  const a = await createTestAccount();
  const ws = await a.call("workspaces.create", { name: "Ops" });
  const folder = await a.call("folders.create", { workspaceId: ws.id, name: "Plans" });
  const board = await a.call("boards.create", { workspaceId: ws.id, name: "Launch" });
  const status = board.columns.find((c) => c.type === "status" && c.scope === "item")!;
  const working = (status.settings.labels as { id: string; name: string }[]).find((l) => l.name === "In Progress")!;
  const item = await a.call("items.create", { boardId: board.id, name: "Write brief", values: { [status.id]: working.id } });
  return { a, ws, folder, board, item };
}

test("create, get and list docs at the root and in folders", async () => {
  const { a, ws, folder } = await setup();
  const root = await a.call("docs.create", { workspaceId: ws.id, title: "Read me" });
  const plan = await a.call("docs.create", { workspaceId: ws.id, folderId: folder.id, title: "Launch plan", body: "# Plan" });
  expect(root).toMatchObject({ folderId: null, body: "", path: [], createdBy: a.userId, updatedByName: "Owner" });
  expect(await a.call("docs.get", { docId: plan.id })).toMatchObject({ title: "Launch plan", body: "# Plan", folderId: folder.id, path: [{ id: folder.id, name: "Plans" }] });
  expect((await a.call("docs.list", { workspaceId: ws.id })).docs.map((d) => d.title)).toEqual(["Launch plan", "Read me"]);
  expect((await a.call("docs.list", { folderId: folder.id })).docs.map((d) => d.title)).toEqual(["Launch plan"]);
  expect((await a.call("docs.list", { workspaceId: ws.id, query: "read" })).docs.map((d) => d.title)).toEqual(["Read me"]);
  await expect(a.call("docs.list", {})).rejects.toMatchObject({ code: "invalid" });
});

test("updates check expectedUpdatedAt and record who changed the doc", async () => {
  const { a, ws } = await setup();
  const mate = await addMember(a.accountId);
  const doc = await a.call("docs.create", { workspaceId: ws.id, title: "Notes" });
  const first = await mate.call("docs.update", { docId: doc.id, body: "Hello", expectedUpdatedAt: doc.updatedAt });
  expect(first).toMatchObject({ body: "Hello", updatedBy: mate.userId, updatedByName: "Teammate" });
  expect(first.updatedAt > doc.updatedAt).toBe(true);
  await expect(a.call("docs.update", { docId: doc.id, body: "Stale", expectedUpdatedAt: doc.updatedAt }))
    .rejects.toMatchObject({ code: "conflict", message: "This doc changed since you opened it" });
  expect(await a.call("docs.update", { docId: doc.id, body: "Overwrite" })).toMatchObject({ body: "Overwrite", updatedBy: a.userId });
});

test("two concurrent updates with the same expectedUpdatedAt: one wins, the other gets conflict", async () => {
  const { a, ws } = await setup();
  const doc = await a.call("docs.create", { workspaceId: ws.id, title: "Notes" });
  // Open two pooled connections first, so both updates read before either writes.
  await Promise.all([a.call("docs.get", { docId: doc.id }), a.call("docs.get", { docId: doc.id })]);
  const results = await Promise.allSettled(["First", "Second"].map((body) =>
    a.call("docs.update", { docId: doc.id, body, expectedUpdatedAt: doc.updatedAt })));
  const won = results.filter((r) => r.status === "fulfilled");
  const lost = results.filter((r) => r.status === "rejected");
  expect(won).toHaveLength(1);
  expect(lost).toHaveLength(1);
  expect(lost[0]!.reason).toMatchObject({ code: "conflict", message: "This doc changed since you opened it" });
  expect((await a.call("docs.get", { docId: doc.id })).body).toBe(won[0]!.value.body);
});

test("an update needs a title or a body", async () => {
  const { a, ws } = await setup();
  const doc = await a.call("docs.create", { workspaceId: ws.id, title: "Notes" });
  await expect(a.call("docs.update", { docId: doc.id })).rejects.toMatchObject({ code: "invalid" });
});

test("tuesday://item links resolve to the item's name and status", async () => {
  const { a, ws, item, board } = await setup();
  const other = await a.call("items.create", { boardId: board.id, name: "Gone soon" });
  const doc = await a.call("docs.create", { workspaceId: ws.id, title: "Plan", body: `See tuesday://item/${item.id} and [x](tuesday://item/${other.id}) and tuesday://item/${item.id}` });
  expect(doc.links).toEqual([
    { itemId: item.id, name: "Write brief", boardId: board.id, boardName: "Launch", status: { name: "In Progress", color: "orange" } },
    { itemId: other.id, name: "Gone soon", boardId: board.id, boardName: "Launch", status: null },
  ]);
  await a.call("items.delete", { itemId: other.id });
  expect((await a.call("docs.get", { docId: doc.id })).links.map((l) => l.itemId)).toEqual([item.id]);
  expect((await a.call("docs.links", { itemIds: [item.id, other.id] })).links.map((l) => l.name)).toEqual(["Write brief"]);
});

test("delete is undoable; a doc whose folder is gone comes back at the root", async () => {
  const { a, ws, folder } = await setup();
  const doc = await a.call("docs.create", { workspaceId: ws.id, folderId: folder.id, title: "Plan" });
  await a.call("docs.delete", { docId: doc.id });
  await expect(a.call("docs.get", { docId: doc.id })).rejects.toMatchObject({ code: "not_found" });
  await a.call("folders.delete", { folderId: folder.id });
  const { entries } = await a.call("activity.list", { targetId: doc.id });
  await a.call("activity.undo", { activityId: entries.find((e) => e.action === "docs.delete")!.id });
  expect(await a.call("docs.get", { docId: doc.id })).toMatchObject({ folderId: null, path: [] });
});

test("cross-account: another account's docs, folders, workspaces and items are not found", async () => {
  const { a, ws, folder, item } = await setup();
  const doc = await a.call("docs.create", { workspaceId: ws.id, title: "Plan" });
  const b = await createTestAccount();
  const theirs = await b.call("workspaces.create", { name: "Theirs" });
  await expect(b.call("docs.get", { docId: doc.id })).rejects.toMatchObject({ code: "not_found" });
  await expect(b.call("docs.update", { docId: doc.id, body: "x" })).rejects.toMatchObject({ code: "not_found" });
  await expect(b.call("docs.delete", { docId: doc.id })).rejects.toMatchObject({ code: "not_found" });
  await expect(b.call("docs.create", { workspaceId: ws.id, title: "x" })).rejects.toMatchObject({ code: "not_found" });
  await expect(b.call("docs.create", { workspaceId: theirs.id, folderId: folder.id, title: "x" })).rejects.toMatchObject({ code: "not_found" });
  await expect(b.call("docs.list", { folderId: folder.id })).rejects.toMatchObject({ code: "not_found" });
  expect((await b.call("docs.links", { itemIds: [item.id] })).links).toEqual([]);
});
