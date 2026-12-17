import { eq } from "drizzle-orm";
import { expect, test } from "vitest";
import { comments, items } from "../src/db/schema/work.ts";
import { addMember, createTestAccount, db } from "./helpers.ts";

async function setup() {
  const a = await createTestAccount();
  const ws = await a.call("workspaces.create", { name: "Ops" });
  const board = await a.call("boards.create", { workspaceId: ws.id, name: "Launch" });
  const col = (title: string, scope = "item") => board.columns.find((c) => c.title === title && c.scope === scope)!;
  const doneId = (col("Status").settings as { labels: { id: string; name: string }[] }).labels.find((l) => l.name === "Done")!.id;
  return { a, board, col, doneId };
}

test("create an item with values, then update and clear a value", async () => {
  const { a, board, col, doneId } = await setup();
  const item = await a.call("items.create", { boardId: board.id, name: "Write spec", values: { [col("Owner").id]: [a.userId] } });
  expect(item.groupId).toBe(board.groups[0]!.id);
  const updated = await a.call("items.update", { itemId: item.id, values: { [col("Status").id]: doneId, [col("Owner").id]: null } });
  expect(updated.values).toEqual({ [col("Status").id]: doneId });
});

test("invalid values are rejected with a fix-it message", async () => {
  const { a, board, col } = await setup();
  const item = await a.call("items.create", { boardId: board.id, name: "x" });
  await expect(a.call("items.update", { itemId: item.id, values: { [col("Status").id]: "Finished" } }))
    .rejects.toThrow(/To Do, In Progress, Stuck, Backlog, Done/);
});

test("people must be members; teammates are allowed", async () => {
  const { a, board, col } = await setup();
  const mate = await addMember(a.accountId);
  const item = await a.call("items.create", { boardId: board.id, name: "x", values: { [col("Owner").id]: [mate.userId] } });
  expect(item.values[col("Owner").id]).toEqual([mate.userId]);
  const outsider = await createTestAccount();
  await expect(a.call("items.update", { itemId: item.id, values: { [col("Owner").id]: [outsider.userId] } }))
    .rejects.toMatchObject({ code: "invalid" });
});

test("an Owner column set to its creator fills in whoever creates the item", async () => {
  const { a, board, col } = await setup();
  const owner = col("Owner").id;
  const mate = await addMember(a.accountId);
  expect((await a.call("items.create", { boardId: board.id, name: "Before" })).values).toEqual({});

  await a.call("columns.update", { columnId: owner, settings: { defaultToCreator: true } });
  expect((await a.call("items.create", { boardId: board.id, name: "Mine" })).values).toEqual({ [owner]: [a.userId] });
  expect((await mate.call("items.create", { boardId: board.id, name: "Theirs" })).values).toEqual({ [owner]: [mate.userId] });
  // A choice wins, and so does choosing nobody.
  expect((await a.call("items.create", { boardId: board.id, name: "Given", values: { [owner]: [mate.userId] } })).values).toEqual({ [owner]: [mate.userId] });
  expect((await a.call("items.create", { boardId: board.id, name: "Nobody", values: { [owner]: null } })).values).toEqual({});
  // Each scope has its own column: the subitems' Owner is still off.
  const parent = await a.call("items.create", { boardId: board.id, name: "Parent" });
  expect((await a.call("items.create", { boardId: board.id, parentId: parent.id, name: "Sub" })).values).toEqual({});
});

test("a form or an automation creates items for nobody in particular", async () => {
  const { a, board, col } = await setup();
  await a.call("columns.update", { columnId: col("Owner").id, settings: { defaultToCreator: true } });
  for (const via of ["form", "automation", "email"] as const) {
    expect((await a.via(via).call("items.create", { boardId: board.id, name: via })).values).toEqual({});
  }
});

test("subitems use subitem columns, are one level deep, and come back in get", async () => {
  const { a, board, col } = await setup();
  const parent = await a.call("items.create", { boardId: board.id, name: "Parent" });
  const sub = await a.call("items.create", { boardId: board.id, parentId: parent.id, name: "Child", values: { [col("Owner", "subitem").id]: [a.userId] } });
  expect(sub.parentId).toBe(parent.id);
  await expect(a.call("items.create", { boardId: board.id, parentId: sub.id, name: "Grandchild" })).rejects.toMatchObject({ code: "invalid" });
  await expect(a.call("items.update", { itemId: sub.id, values: { [col("Priority").id]: "x" } })).rejects.toThrow(/Unknown column/);
  const got = await a.call("items.get", { itemId: parent.id });
  expect(got.subitems.map((s) => s.name)).toEqual(["Child"]);
  expect((await a.call("items.list", { boardId: board.id })).items.map((i) => i.name)).toEqual(["Parent"]);
  expect((await a.call("items.list", { boardId: board.id, includeSubitems: true })).items).toHaveLength(2);
});

test("move, search, bulk update and delete", async () => {
  const { a, board, col, doneId } = await setup();
  const g2 = await a.call("groups.create", { boardId: board.id, name: "Done" });
  const i1 = await a.call("items.create", { boardId: board.id, name: "Call the vet" });
  const i2 = await a.call("items.create", { boardId: board.id, name: "Email vendor" });
  expect((await a.call("items.move", { itemId: i1.id, groupId: g2.id })).groupId).toBe(g2.id);
  expect((await a.call("items.search", { query: "VET" })).items.map((i) => i.id)).toEqual([i1.id]);
  const bulk = await a.call("items.bulkUpdate", { itemIds: [i1.id, i2.id], values: { [col("Status").id]: doneId } });
  expect(bulk.items.every((i) => i.values[col("Status").id] === doneId)).toBe(true);
  await a.call("items.delete", { itemId: i2.id });
  await expect(a.call("items.get", { itemId: i2.id })).rejects.toMatchObject({ code: "not_found" });
});

test("cross-account: items are invisible and unwritable from another account", async () => {
  const { a, board } = await setup();
  const item = await a.call("items.create", { boardId: board.id, name: "Private" });
  const b = await createTestAccount();
  await expect(b.call("items.get", { itemId: item.id })).rejects.toMatchObject({ code: "not_found" });
  await expect(b.call("items.update", { itemId: item.id, name: "x" })).rejects.toMatchObject({ code: "not_found" });
  await expect(b.call("items.create", { boardId: board.id, name: "x" })).rejects.toMatchObject({ code: "not_found" });
  await expect(b.call("items.bulkUpdate", { itemIds: [item.id], values: {} })).rejects.toMatchObject({ code: "not_found" });
  expect((await b.call("items.search", { query: "Private" })).items).toHaveLength(0);
});

test("deleting an item deletes its live subitems; undo restores exactly those", async () => {
  const { a, board } = await setup();
  const parent = await a.call("items.create", { boardId: board.id, name: "Parent" });
  const kept = await a.call("items.create", { boardId: board.id, parentId: parent.id, name: "Kept" });
  const gone = await a.call("items.create", { boardId: board.id, parentId: parent.id, name: "Gone earlier" });
  await a.call("items.delete", { itemId: gone.id });
  await a.call("items.delete", { itemId: parent.id });
  await expect(a.call("items.get", { itemId: kept.id })).rejects.toMatchObject({ code: "not_found" });
  expect((await a.call("items.list", { boardId: board.id, includeSubitems: true })).items).toHaveLength(0);
  expect((await a.call("items.search", { query: "Kept" })).items).toHaveLength(0);

  const { entries } = await a.call("activity.list", { targetId: parent.id });
  const entry = entries.find((e) => e.action === "items.delete")!;
  expect(entry.after).toMatchObject({ subitemIds: [kept.id] });
  await a.call("activity.undo", { activityId: entry.id });
  const got = await a.call("items.get", { itemId: parent.id });
  expect(got.subitems.map((s) => s.id)).toEqual([kept.id]);
  await expect(a.call("items.get", { itemId: gone.id })).rejects.toMatchObject({ code: "not_found" });
});

test("a subitem whose parent is deleted is not found", async () => {
  const { a, board } = await setup();
  const parent = await a.call("items.create", { boardId: board.id, name: "Parent" });
  const sub = await a.call("items.create", { boardId: board.id, parentId: parent.id, name: "Child" });
  // Only the parent is deleted here (bypassing items.delete), so loadItem must check the parent itself.
  await db.update(items).set({ deletedAt: new Date() }).where(eq(items.id, parent.id));
  await expect(a.call("items.get", { itemId: sub.id })).rejects.toMatchObject({ code: "not_found" });
  await expect(a.call("items.update", { itemId: sub.id, name: "x" })).rejects.toMatchObject({ code: "not_found" });
});

test("items on a deleted board are hidden from search and cannot be bulk updated", async () => {
  const { a, board, col, doneId } = await setup();
  const item = await a.call("items.create", { boardId: board.id, name: "Orphan candidate" });
  await a.call("boards.delete", { boardId: board.id });
  expect((await a.call("items.search", { query: "Orphan" })).items).toHaveLength(0);
  await expect(a.call("items.search", { query: "Orphan", boardId: board.id })).rejects.toMatchObject({ code: "not_found" });
  await expect(a.call("items.bulkUpdate", { itemIds: [item.id], values: { [col("Status").id]: doneId } }))
    .rejects.toMatchObject({ code: "not_found" });
});

test("search returns each item's board name and status", async () => {
  const { a, board, col } = await setup();
  const label = (col("Status").settings as { labels: { id: string; name: string; color: string }[] }).labels.find((l) => l.name === "Stuck")!;
  const kit = await a.call("items.create", { boardId: board.id, name: "Press kit", values: { [col("Status").id]: label.id } });
  const release = await a.call("items.create", { boardId: board.id, name: "Press release" });
  const found = (await a.call("items.search", { query: "press" })).items;
  expect(found.map((i) => i.id)).toEqual([kit.id, release.id]);
  expect(found.map((i) => i.boardName)).toEqual(["Launch", "Launch"]);
  expect(found[0]!.status).toEqual({ name: label.name, color: label.color });
  expect(found[1]!.status).toBeNull();
});

test("search can return the most recently changed items first", async () => {
  const { a, board } = await setup();
  const kit = await a.call("items.create", { boardId: board.id, name: "Press kit" });
  const release = await a.call("items.create", { boardId: board.id, name: "Press release" });
  const ids = async (order?: "oldest" | "recent") => (await a.call("items.search", { query: "press", ...(order ? { order } : {}) })).items.map((i) => i.id);
  expect(await ids()).toEqual([kit.id, release.id]);
  expect(await ids("recent")).toEqual([release.id, kit.id]);
  await a.call("items.update", { itemId: kit.id, name: "Press kit, final" });
  expect(await ids("recent")).toEqual([kit.id, release.id]);
  expect(await ids("oldest")).toEqual([kit.id, release.id]);
});

test("search reads a subitem's status from the board's subitem Status column", async () => {
  const { a, board, col } = await setup();
  const subStatus = col("Status", "subitem");
  const label = (subStatus.settings as { labels: { id: string; name: string; color: string }[] }).labels[0]!;
  const parent = await a.call("items.create", { boardId: board.id, name: "Parent task" });
  const sub = await a.call("items.create", { boardId: board.id, parentId: parent.id, name: "Child task", values: { [subStatus.id]: label.id } });
  const found = (await a.call("items.search", { query: "child task" })).items;
  expect(found).toEqual([expect.objectContaining({ id: sub.id, boardName: "Launch", status: { name: label.name, color: label.color } })]);
});

test("search status is null when the board's only status column is titled Priority", async () => {
  const { a, board, col, doneId } = await setup();
  await a.call("columns.update", { columnId: col("Status").id, title: "Priority" });
  await a.call("items.create", { boardId: board.id, name: "Ranked task", values: { [col("Status").id]: doneId } });
  const found = (await a.call("items.search", { query: "ranked" })).items;
  expect(found).toHaveLength(1);
  expect(found[0]!.boardName).toBe("Launch");
  expect(found[0]!.status).toBeNull();
});

test("cross-account: items.search with another account's board id is not_found", async () => {
  const { board } = await setup();
  const b = await createTestAccount();
  await expect(b.call("items.search", { query: "x", boardId: board.id })).rejects.toMatchObject({ code: "not_found" });
  await expect(b.call("items.search", { query: "x", boardId: "00000000-0000-4000-8000-000000000000" })).rejects.toMatchObject({ code: "not_found" });
});

test("items carry their comment count: per item and subitem, 0 when there are none", async () => {
  const { a, board } = await setup();
  const g2 = await a.call("groups.create", { boardId: board.id, name: "Later" });
  const busy = await a.call("items.create", { boardId: board.id, name: "Busy" });
  const quiet = await a.call("items.create", { boardId: board.id, name: "Quiet" });
  const sub = await a.call("items.create", { boardId: board.id, parentId: busy.id, name: "Child" });
  expect(busy.commentCount).toBe(0);
  await a.call("comments.create", { itemId: busy.id, body: "one" });
  await a.call("comments.create", { itemId: busy.id, body: "two" });
  await a.call("comments.create", { itemId: sub.id, body: "sub" });

  const counts = (list: { id: string; commentCount: number }[]) => Object.fromEntries(list.map((i) => [i.id, i.commentCount]));
  // A subitem counts its own comments only, and the parent doesn't add them.
  expect(counts((await a.call("items.list", { boardId: board.id, includeSubitems: true })).items))
    .toEqual({ [busy.id]: 2, [quiet.id]: 0, [sub.id]: 1 });
  const got = await a.call("items.get", { itemId: busy.id });
  expect(got.commentCount).toBe(2);
  expect(counts(got.subitems)).toEqual({ [sub.id]: 1 });
  expect(counts((await a.call("items.search", { query: "Busy" })).items)).toEqual({ [busy.id]: 2 });
  // Writes return the true count too, so the board keeps it when it adopts the saved item.
  expect((await a.call("items.update", { itemId: busy.id, name: "Busier" })).commentCount).toBe(2);
  expect((await a.call("items.move", { itemId: busy.id, groupId: g2.id })).commentCount).toBe(2);
  expect(counts((await a.call("items.bulkUpdate", { itemIds: [busy.id, quiet.id], values: {} })).items))
    .toEqual({ [busy.id]: 2, [quiet.id]: 0 });
});

test("bulkMove puts items after the target group's items, in the order given", async () => {
  const { a, board } = await setup();
  const g2 = await a.call("groups.create", { boardId: board.id, name: "Later" });
  const there = await a.call("items.create", { boardId: board.id, groupId: g2.id, name: "Already there" });
  const i1 = await a.call("items.create", { boardId: board.id, name: "One" });
  const i2 = await a.call("items.create", { boardId: board.id, name: "Two" });
  const i3 = await a.call("items.create", { boardId: board.id, name: "Three" });
  const sub = await a.call("items.create", { boardId: board.id, parentId: i2.id, name: "Child" });
  const { items: moved } = await a.call("items.bulkMove", { itemIds: [i3.id, i1.id, i2.id, i1.id], groupId: g2.id });
  expect(moved.map((i) => i.id)).toEqual([i3.id, i1.id, i2.id]);
  expect(moved.every((i) => i.groupId === g2.id)).toBe(true);
  const listed = (await a.call("items.list", { boardId: board.id, groupId: g2.id })).items;
  expect(listed.map((i) => i.id)).toEqual([there.id, i3.id, i1.id, i2.id]);
  const positions = listed.map((i) => i.position);
  expect(positions).toEqual([...positions].sort((x, y) => x - y));
  expect(new Set(positions).size).toBe(positions.length);
  // Subitems follow their parent's group.
  expect((await a.call("items.get", { itemId: sub.id })).groupId).toBe(g2.id);
});

test("bulkMove logs items.move per item, and undoing one puts only that item back", async () => {
  const { a, board } = await setup();
  const first = board.groups[0]!.id;
  const g2 = await a.call("groups.create", { boardId: board.id, name: "Later" });
  const i1 = await a.call("items.create", { boardId: board.id, name: "One" });
  const i2 = await a.call("items.create", { boardId: board.id, name: "Two" });
  await a.call("items.bulkMove", { itemIds: [i1.id, i2.id], groupId: g2.id });
  const entryFor = async (id: string) => (await a.call("activity.list", { targetId: id })).entries.filter((e) => e.action === "items.move");
  const [e1] = await entryFor(i1.id);
  expect(await entryFor(i2.id)).toHaveLength(1);
  expect(e1!.before).toEqual({ groupId: first, position: i1.position });
  await a.call("activity.undo", { activityId: e1!.id });
  const back = await a.call("items.get", { itemId: i1.id });
  expect([back.groupId, back.position]).toEqual([first, i1.position]);
  expect((await a.call("items.get", { itemId: i2.id })).groupId).toBe(g2.id);
});

test("bulkMove rejects subitems, a group on another board and items from two boards; nothing moves", async () => {
  const { a, board } = await setup();
  const first = board.groups[0]!.id;
  const g2 = await a.call("groups.create", { boardId: board.id, name: "Later" });
  const item = await a.call("items.create", { boardId: board.id, name: "Top" });
  const sub = await a.call("items.create", { boardId: board.id, parentId: item.id, name: "Child" });
  const other = await a.call("boards.create", { workspaceId: board.workspaceId, name: "Other" });
  const elsewhere = await a.call("items.create", { boardId: other.id, name: "Elsewhere" });
  await expect(a.call("items.bulkMove", { itemIds: [item.id, sub.id], groupId: g2.id }))
    .rejects.toMatchObject({ code: "invalid", message: expect.stringContaining("Subitems move with their parent item") });
  await expect(a.call("items.bulkMove", { itemIds: [item.id], groupId: other.groups[0]!.id })).rejects.toMatchObject({ code: "invalid" });
  await expect(a.call("items.bulkMove", { itemIds: [item.id, elsewhere.id], groupId: g2.id }))
    .rejects.toMatchObject({ code: "invalid", message: expect.stringContaining("Move items from one board at a time") });
  expect((await a.call("items.get", { itemId: item.id })).groupId).toBe(first);
  expect((await a.call("items.get", { itemId: elsewhere.id })).groupId).toBe(other.groups[0]!.id);
  expect((await a.call("activity.list", { targetId: item.id })).entries.filter((e) => e.action === "items.move")).toHaveLength(0);
});

test("cross-account: bulkMove with another account's item is not_found and moves nothing", async () => {
  const { a, board } = await setup();
  const g2 = await a.call("groups.create", { boardId: board.id, name: "Later" });
  const mine = await a.call("items.create", { boardId: board.id, name: "Mine" });
  const b = await createTestAccount();
  const bWs = await b.call("workspaces.create", { name: "B" });
  const bBoard = await b.call("boards.create", { workspaceId: bWs.id, name: "B board" });
  const theirs = await b.call("items.create", { boardId: bBoard.id, name: "Theirs" });
  await expect(a.call("items.bulkMove", { itemIds: [mine.id, theirs.id], groupId: g2.id })).rejects.toMatchObject({ code: "not_found" });
  await expect(b.call("items.bulkMove", { itemIds: [mine.id], groupId: g2.id })).rejects.toMatchObject({ code: "not_found" });
  await expect(b.call("items.bulkMove", { itemIds: [theirs.id], groupId: g2.id })).rejects.toMatchObject({ code: "not_found" });
  expect((await a.call("items.get", { itemId: mine.id })).groupId).toBe(board.groups[0]!.id);
  expect((await b.call("items.get", { itemId: theirs.id })).groupId).toBe(bBoard.groups[0]!.id);
});

test("bulkDelete deletes items with their subitems; undo restores one item with its subitems", async () => {
  const { a, board } = await setup();
  const p1 = await a.call("items.create", { boardId: board.id, name: "First" });
  const s1 = await a.call("items.create", { boardId: board.id, parentId: p1.id, name: "First child" });
  const p2 = await a.call("items.create", { boardId: board.id, name: "Second" });
  const s2 = await a.call("items.create", { boardId: board.id, parentId: p2.id, name: "Second child" });
  const kept = await a.call("items.create", { boardId: board.id, name: "Kept" });
  expect(await a.call("items.bulkDelete", { itemIds: [p1.id, p2.id, p1.id] })).toEqual({ deleted: 2 });
  expect((await a.call("items.list", { boardId: board.id, includeSubitems: true })).items.map((i) => i.id)).toEqual([kept.id]);

  const entry = (await a.call("activity.list", { targetId: p1.id })).entries.find((e) => e.action === "items.delete")!;
  expect(entry.after).toMatchObject({ subitemIds: [s1.id] });
  expect((await a.call("activity.list", { targetId: p2.id })).entries.filter((e) => e.action === "items.delete")).toHaveLength(1);
  await a.call("activity.undo", { activityId: entry.id });
  expect((await a.call("items.get", { itemId: p1.id })).subitems.map((s) => s.id)).toEqual([s1.id]);
  await expect(a.call("items.get", { itemId: p2.id })).rejects.toMatchObject({ code: "not_found" });
  await expect(a.call("items.get", { itemId: s2.id })).rejects.toMatchObject({ code: "not_found" });
});

test("bulkDelete takes subitem ids; a subitem listed with its parent goes with the parent", async () => {
  const { a, board } = await setup();
  const parent = await a.call("items.create", { boardId: board.id, name: "Parent" });
  const sub = await a.call("items.create", { boardId: board.id, parentId: parent.id, name: "Child" });
  const lone = await a.call("items.create", { boardId: board.id, parentId: parent.id, name: "Lone child" });
  expect(await a.call("items.bulkDelete", { itemIds: [lone.id] })).toEqual({ deleted: 1 });
  expect((await a.call("items.get", { itemId: parent.id })).subitems.map((s) => s.id)).toEqual([sub.id]);
  expect(await a.call("items.bulkDelete", { itemIds: [sub.id, parent.id] })).toEqual({ deleted: 2 });
  const entry = (await a.call("activity.list", { targetId: parent.id })).entries.find((e) => e.action === "items.delete")!;
  expect(entry.after).toMatchObject({ subitemIds: [sub.id] });
  expect((await a.call("activity.list", { targetId: sub.id })).entries.filter((e) => e.action === "items.delete")).toHaveLength(0);
});

test("cross-account: bulkDelete with another account's item is not_found and deletes nothing", async () => {
  const { a, board } = await setup();
  const mine = await a.call("items.create", { boardId: board.id, name: "Mine" });
  const b = await createTestAccount();
  const bWs = await b.call("workspaces.create", { name: "B" });
  const bBoard = await b.call("boards.create", { workspaceId: bWs.id, name: "B board" });
  const theirs = await b.call("items.create", { boardId: bBoard.id, name: "Theirs" });
  await expect(a.call("items.bulkDelete", { itemIds: [mine.id, theirs.id] })).rejects.toMatchObject({ code: "not_found" });
  await expect(b.call("items.bulkDelete", { itemIds: [mine.id] })).rejects.toMatchObject({ code: "not_found" });
  expect((await a.call("items.get", { itemId: mine.id })).id).toBe(mine.id);
  expect((await b.call("items.get", { itemId: theirs.id })).id).toBe(theirs.id);
});

test("cross-account: another account's comments are never counted", async () => {
  const { a, board } = await setup();
  const item = await a.call("items.create", { boardId: board.id, name: "Mine" });
  await a.call("comments.create", { itemId: item.id, body: "mine" });
  const b = await createTestAccount();
  // A row that names this item but belongs to another account (bypassing the actions) must not count.
  await db.insert(comments).values({ accountId: b.accountId, itemId: item.id, authorId: b.userId, body: "stray" });
  expect((await a.call("items.list", { boardId: board.id })).items.map((i) => i.commentCount)).toEqual([1]);
  expect((await a.call("items.get", { itemId: item.id })).commentCount).toBe(1);
});
