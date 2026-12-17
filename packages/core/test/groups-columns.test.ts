import { expect, test } from "vitest";
import { createTestAccount } from "./helpers.ts";

async function setup() {
  const a = await createTestAccount();
  const ws = await a.call("workspaces.create", { name: "Ops" });
  const board = await a.call("boards.create", { workspaceId: ws.id, name: "Launch" });
  return { a, board };
}

test("groups are created last and can be renamed", async () => {
  const { a, board } = await setup();
  const g = await a.call("groups.create", { boardId: board.id, name: "Next week" });
  expect(g.position).toBeGreaterThan(board.groups[0]!.position);
  expect((await a.call("groups.update", { groupId: g.id, name: "Later" })).name).toBe("Later");
});

test("a group's new position changes the board's group order", async () => {
  const { a, board } = await setup();
  const g = await a.call("groups.create", { boardId: board.id, name: "First" });
  await a.call("groups.update", { groupId: g.id, position: board.groups[0]!.position - 1 });
  const after = await a.call("boards.get", { boardId: board.id });
  expect(after.groups.map((x) => x.name)).toEqual(["First", "Tasks"]);
});

test("deleting a group with items needs moveItemsTo", async () => {
  const { a, board } = await setup();
  const other = await a.call("groups.create", { boardId: board.id, name: "Other" });
  await a.call("items.create", { boardId: board.id, groupId: board.groups[0]!.id, name: "Task" });
  await expect(a.call("groups.delete", { groupId: board.groups[0]!.id })).rejects.toMatchObject({ code: "conflict" });
  await a.call("groups.delete", { groupId: board.groups[0]!.id, moveItemsTo: other.id });
  const list = await a.call("items.list", { boardId: board.id });
  expect(list.items.map((i) => i.groupId)).toEqual([other.id]);
});

test("columns: create with default settings, update title, reject unknown type", async () => {
  const { a, board } = await setup();
  const col = await a.call("columns.create", { boardId: board.id, type: "status", title: "Stage" });
  expect((col.settings as { labels: unknown[] }).labels).toHaveLength(5);
  expect((await a.call("columns.update", { columnId: col.id, title: "Phase" })).title).toBe("Phase");
  await expect(a.call("columns.create", { boardId: board.id, type: "mirror", title: "x" })).rejects.toMatchObject({ code: "invalid" });
});

test("cross-account: another account cannot touch groups or columns", async () => {
  const { board } = await setup();
  const b = await createTestAccount();
  await expect(b.call("groups.create", { boardId: board.id, name: "x" })).rejects.toMatchObject({ code: "not_found" });
  await expect(b.call("columns.delete", { columnId: board.columns[0]!.id })).rejects.toMatchObject({ code: "not_found" });
  await expect(b.call("groups.update", { groupId: board.groups[0]!.id, name: "x" })).rejects.toMatchObject({ code: "not_found" });
});

test("deleting a group that holds only deleted items needs moveItemsTo, and the items stay restorable", async () => {
  const { a, board } = await setup();
  const other = await a.call("groups.create", { boardId: board.id, name: "Other" });
  const item = await a.call("items.create", { boardId: board.id, groupId: board.groups[0]!.id, name: "Old task" });
  await a.call("items.delete", { itemId: item.id });
  await expect(a.call("groups.delete", { groupId: board.groups[0]!.id })).rejects.toMatchObject({ code: "conflict" });
  await a.call("groups.delete", { groupId: board.groups[0]!.id, moveItemsTo: other.id });
  const { entries } = await a.call("activity.list", { targetId: item.id });
  await a.call("activity.undo", { activityId: entries.find((e) => e.action === "items.delete")!.id });
  expect((await a.call("items.get", { itemId: item.id })).groupId).toBe(other.id);
});

test("columns.update validates the Plan 2c settings", async () => {
  const { a, board } = await setup();
  const status = board.columns.find((c) => c.scope === "item" && c.type === "status")!;
  const done = (status.settings.labels as { id: string; name: string }[]).find((l) => l.name === "Done")!;
  const updated = await a.call("columns.update", { columnId: status.id, settings: { ...status.settings, doneLabelId: done.id, width: 200 } });
  expect(updated.settings).toMatchObject({ doneLabelId: done.id, width: 200 });
  await expect(a.call("columns.update", { columnId: status.id, settings: { ...status.settings, doneLabelId: "missing" } })).rejects.toMatchObject({ code: "invalid" });

  const score = await a.call("columns.create", { boardId: board.id, type: "rating", title: "Score", settings: { max: 10 } });
  const item = await a.call("items.create", { boardId: board.id, name: "Task", values: { [score.id]: 8 } });
  expect(item.values[score.id]).toBe(8);
  await a.call("columns.update", { columnId: score.id, settings: { max: 5 } });
  await expect(a.call("items.update", { itemId: item.id, values: { [score.id]: 7 } })).rejects.toMatchObject({ code: "invalid" });
});

test("columns.update merges partial settings over the stored ones, so labels and item values survive", async () => {
  const { a, board } = await setup();
  const status = board.columns.find((c) => c.scope === "item" && c.type === "status")!;
  const labels = status.settings.labels as { id: string; name: string }[];
  const done = labels.find((l) => l.name === "Done")!;
  await a.call("columns.update", { columnId: status.id, settings: { ...status.settings, doneLabelId: done.id } });
  const item = await a.call("items.create", { boardId: board.id, name: "Ship it", values: { [status.id]: done.id } });

  const resized = await a.call("columns.update", { columnId: status.id, settings: { width: 200 } });
  expect(resized.settings).toEqual({ labels, doneLabelId: done.id, width: 200 });

  const after = await a.call("boards.get", { boardId: board.id });
  const stored = after.columns.find((c) => c.id === status.id)!;
  expect((stored.settings.labels as { id: string }[]).map((l) => l.id)).toEqual(labels.map((l) => l.id));
  const value = (await a.call("items.get", { itemId: item.id })).values[status.id];
  expect(value).toBe(done.id);
  expect((stored.settings.labels as { id: string; name: string }[]).find((l) => l.id === value)?.name).toBe("Done");
  // The stored label still validates: the item can be set to it again.
  await a.call("items.update", { itemId: item.id, values: { [status.id]: done.id } });
});

test("columns.update removes a setting sent as null, and still validates the merged result", async () => {
  const { a, board } = await setup();
  const status = board.columns.find((c) => c.scope === "item" && c.type === "status")!;
  const done = (status.settings.labels as { id: string; name: string }[]).find((l) => l.name === "Done")!;
  await a.call("columns.update", { columnId: status.id, settings: { doneLabelId: done.id, width: 240 } });
  const cleared = await a.call("columns.update", { columnId: status.id, settings: { doneLabelId: null } });
  expect(cleared.settings).toEqual({ labels: status.settings.labels, width: 240 });
  await expect(a.call("columns.update", { columnId: status.id, settings: { labels: null } })).rejects.toMatchObject({ code: "invalid" });
  await expect(a.call("columns.update", { columnId: status.id, settings: { width: 20 } })).rejects.toMatchObject({ code: "invalid" });
});

test("cross-account: another account cannot change column settings", async () => {
  const { a, board } = await setup();
  const b = await createTestAccount();
  const column = board.columns[0]!;
  await expect(b.call("columns.update", { columnId: column.id, settings: { width: 300 } })).rejects.toMatchObject({ code: "not_found" });
  const after = await a.call("boards.get", { boardId: board.id });
  expect(after.columns.find((c) => c.id === column.id)?.settings.width).toBeUndefined();
});

test("deleteItems deletes a group with its items and subitems, and logs how many", async () => {
  const { a, board } = await setup();
  const other = await a.call("groups.create", { boardId: board.id, name: "Other" });
  const group = board.groups[0]!;
  const task = await a.call("items.create", { boardId: board.id, groupId: group.id, name: "Task" });
  await a.call("items.create", { boardId: board.id, parentId: task.id, name: "Step" });
  const kept = await a.call("items.create", { boardId: board.id, groupId: other.id, name: "Kept" });

  await a.call("groups.delete", { groupId: group.id, deleteItems: true });
  const after = await a.call("boards.get", { boardId: board.id });
  expect(after.groups.map((g) => g.id)).toEqual([other.id]);
  const list = await a.call("items.list", { boardId: board.id });
  expect(list.items.map((i) => i.id)).toEqual([kept.id]);
  await expect(a.call("items.get", { itemId: task.id })).rejects.toMatchObject({ code: "not_found" });

  const { entries } = await a.call("activity.list", { targetId: group.id });
  expect(entries[0]).toMatchObject({ action: "groups.delete", before: { name: group.name, items: 2 } });
  // Groups have no soft delete, so the log can't undo it.
  await expect(a.call("activity.undo", { activityId: entries[0]!.id })).rejects.toMatchObject({ code: "conflict" });
});

test("groups.delete refuses deleteItems together with moveItemsTo", async () => {
  const { a, board } = await setup();
  const other = await a.call("groups.create", { boardId: board.id, name: "Other" });
  await expect(a.call("groups.delete", { groupId: board.groups[0]!.id, moveItemsTo: other.id, deleteItems: true }))
    .rejects.toMatchObject({ code: "invalid" });
});

test("cross-account: another account cannot delete a group or its items", async () => {
  const { a, board } = await setup();
  const item = await a.call("items.create", { boardId: board.id, groupId: board.groups[0]!.id, name: "Task" });
  const b = await createTestAccount();
  await expect(b.call("groups.delete", { groupId: board.groups[0]!.id, deleteItems: true })).rejects.toMatchObject({ code: "not_found" });
  expect((await a.call("items.get", { itemId: item.id })).name).toBe("Task");
});

test("columns.update moves a column with a fractional position and logs the old and new one", async () => {
  const { a, board } = await setup();
  const [first, second] = board.columns.filter((c) => c.scope === "item");
  const moved = await a.call("columns.update", { columnId: second!.id, position: first!.position - 0.5 });
  expect(moved.position).toBe(first!.position - 0.5);
  const after = await a.call("boards.get", { boardId: board.id });
  expect(after.columns.filter((c) => c.scope === "item")[0]!.id).toBe(second!.id);
  const { entries } = await a.call("activity.list", { targetId: second!.id });
  expect(entries[0]).toMatchObject({ action: "columns.update", before: { position: second!.position }, after: { position: first!.position - 0.5 } });
});

test("columns.update stores several done labels and drops the older doneLabelId; another account gets not_found", async () => {
  const { a, board } = await setup();
  const status = board.columns.find((c) => c.scope === "item" && c.type === "status")!;
  const labels = status.settings.labels as { id: string; name: string }[];
  const ids = [labels[1]!.id, labels[2]!.id];
  const updated = await a.call("columns.update", { columnId: status.id, settings: { doneLabelIds: ids, doneLabelId: null } });
  expect(updated.settings).toEqual({ labels, doneLabelIds: ids });
  await expect(a.call("columns.update", { columnId: status.id, settings: { doneLabelIds: ["missing"] } })).rejects.toMatchObject({ code: "invalid" });

  const b = await createTestAccount();
  await expect(b.call("columns.update", { columnId: status.id, settings: { doneLabelIds: [] } })).rejects.toMatchObject({ code: "not_found" });
  const after = await a.call("boards.get", { boardId: board.id });
  expect(after.columns.find((c) => c.id === status.id)?.settings.doneLabelIds).toEqual(ids);
});
