import { expect, test } from "vitest";
import { localDay } from "../src/my-work/days.ts";
import { addMember, createTestAccount, type TestAccount } from "./helpers.ts";

const LATE = "2020-01-02";

/** A board's Owner, Status and Due date columns and a label lookup. */
async function boardCols(a: TestAccount, boardId: string) {
  const { columns } = await a.call("boards.get", { boardId });
  const col = (type: string) => columns.find((c) => c.scope === "item" && c.type === type)!;
  const status = col("status");
  const labels = status.settings.labels as { id: string; name: string }[];
  const subDue = columns.find((c) => c.scope === "subitem" && c.type === "date")!;
  return { owner: col("people"), status, due: col("date"), subDue, label: (name: string) => labels.find((l) => l.name === name)!.id };
}

/** A workspace with a root board and a board in a folder. */
async function setup() {
  const a = await createTestAccount();
  await a.call("prefs.update", { timeZone: "UTC" });
  const ws = await a.call("workspaces.create", { name: "Ops" });
  const root = await a.call("boards.create", { workspaceId: ws.id, name: "Root" });
  const folder = await a.call("folders.create", { workspaceId: ws.id, name: "Plans" });
  const nested = await a.call("boards.create", { workspaceId: ws.id, name: "Nested", folderId: folder.id });
  const overview = () => a.call("workspaces.overview", { workspaceId: ws.id });
  return { a, ws, root, nested, rootCols: await boardCols(a, root.id), nestedCols: await boardCols(a, nested.id), overview };
}

test("summary sums every board in the workspace, folders included", async () => {
  const { a, root, nested, rootCols: r, nestedCols: n, overview } = await setup();
  const today = localDay(new Date(), "UTC");
  await a.call("items.create", { boardId: root.id, name: "Done", values: { [r.status.id]: r.label("Done") } });
  await a.call("items.create", { boardId: root.id, name: "Late", values: { [r.due.id]: { date: LATE } } });
  await a.call("items.create", { boardId: nested.id, name: "Stuck", values: { [n.status.id]: n.label("Stuck") } });
  await a.call("items.create", { boardId: nested.id, name: "Today", values: { [n.due.id]: { date: today } } });
  await a.call("columns.delete", { columnId: n.status.id });
  const other = await a.call("boards.create", { workspaceId: (await a.call("workspaces.create", { name: "Elsewhere" })).id, name: "X" });
  await a.call("items.create", { boardId: other.id, name: "Not here" });

  // The nested board lost its Status column: its items count, but not towards done % or stuck.
  expect((await overview()).summary).toEqual({ boards: 2, items: 4, withStatus: 2, done: 1, overdue: 1, dueThisWeek: 1, stuck: 0 });
});

test("needs attention: overdue or stuck, not done, top-level, not deleted; the caller's first", async () => {
  const { a, root, nested, rootCols: r, nestedCols: n, overview } = await setup();
  const mate = await addMember(a.accountId);
  await a.call("items.create", { boardId: root.id, name: "Mate late", values: { [r.due.id]: { date: "2019-05-01" }, [r.owner.id]: [mate.userId] } });
  await a.call("items.create", { boardId: nested.id, name: "Stuck mine", values: { [n.status.id]: n.label("Stuck"), [n.owner.id]: [a.userId] } });
  await a.call("items.create", { boardId: root.id, name: "Late mine", values: { [r.due.id]: { date: LATE }, [r.owner.id]: [a.userId] } });
  await a.call("items.create", { boardId: nested.id, name: "Stuck nobody", values: { [n.status.id]: n.label("Stuck") } });
  await a.call("items.create", { boardId: root.id, name: "Late but done", values: { [r.due.id]: { date: LATE }, [r.status.id]: r.label("Done") } });
  const parent = await a.call("items.create", { boardId: root.id, name: "Parent" });
  await a.call("items.create", { boardId: root.id, parentId: parent.id, name: "Late child", values: { [r.subDue.id]: { date: LATE } } });
  const gone = await a.call("items.create", { boardId: root.id, name: "Gone", values: { [r.due.id]: { date: LATE } } });
  await a.call("items.delete", { itemId: gone.id });

  const { needsAttention } = await overview();
  expect(needsAttention.total).toBe(4);
  expect(needsAttention.items.map((i) => i.name)).toEqual(["Late mine", "Stuck mine", "Mate late", "Stuck nobody"]);
  expect(needsAttention.items[0]).toMatchObject({
    boardId: root.id, boardName: "Root", date: LATE, overdue: true, stuck: false, status: null, assigneeIds: [a.userId], mine: true,
  });
  expect(needsAttention.items[1]).toMatchObject({ boardName: "Nested", date: null, overdue: false, stuck: true, status: { name: "Stuck", color: "red" } });
});

test("a Status column titled Priority before the real Status is not read as the status", async () => {
  const { a, ws, root, rootCols: r, overview } = await setup();
  // Copied from monday: a status-type "Priority" placed first, with a red label and a green one.
  const prio = await a.call("columns.create", {
    boardId: root.id, type: "status", title: " priority ",
    settings: { labels: [{ id: "crit", name: "Critical", color: "red" }, { id: "low", name: "Low", color: "green" }] },
  });
  await a.call("columns.update", { columnId: prio.id, position: r.status.position - 1 });
  await a.call("items.create", { boardId: root.id, name: "Shipped", values: { [r.status.id]: r.label("Done"), [prio.id]: "crit" } });
  await a.call("items.create", { boardId: root.id, name: "Blocked", values: { [r.status.id]: r.label("Stuck"), [prio.id]: "low" } });

  const { summary, needsAttention } = await overview();
  expect(summary).toMatchObject({ items: 2, withStatus: 2, done: 1, stuck: 1 });
  expect(needsAttention.items.map((i) => [i.name, i.status?.name])).toEqual([["Blocked", "Stuck"]]);
  const row = (await a.call("workspaces.get", { workspaceId: ws.id })).boards.find((b) => b.id === root.id)!;
  expect(row.status?.columnId).toBe(r.status.id);
});

test("needs attention returns at most 50 rows; the total stays exact, counting an overdue stuck item once", async () => {
  const { a, root, rootCols: r, overview } = await setup();
  for (let i = 0; i < 54; i++) await a.call("items.create", { boardId: root.id, name: `Late ${i}`, values: { [r.due.id]: { date: LATE } } });
  await a.call("items.create", { boardId: root.id, name: "Late and stuck", values: { [r.due.id]: { date: LATE }, [r.status.id]: r.label("Stuck") } });
  const { needsAttention, summary } = await overview();
  expect(summary).toMatchObject({ overdue: 55, stuck: 1 });
  expect(needsAttention.total).toBe(55);
  expect(needsAttention.items).toHaveLength(50);
});

test("activity: this workspace's items and boards, newest first, at most 15, with names and column titles", async () => {
  const { a, root, rootCols: r, overview } = await setup();
  const elsewhere = await a.call("boards.create", { workspaceId: (await a.call("workspaces.create", { name: "Elsewhere" })).id, name: "X" });
  await a.call("items.create", { boardId: elsewhere.id, name: "Not here" });
  const item = await a.call("items.create", { boardId: root.id, name: "Ship" });
  await a.call("items.update", { itemId: item.id, values: { [r.status.id]: r.label("Done") } });

  const { activity } = await overview();
  expect(activity[0]).toMatchObject({
    action: "items.update", actorId: a.userId, boardId: root.id, boardName: "Root", item: { id: item.id, name: "Ship" },
    columnTitles: { [r.status.id]: "Status" },
  });
  expect(activity[1]).toMatchObject({ action: "items.create", item: { name: "Ship" } });
  expect(activity.some((e) => e.action === "boards.create" && e.boardName === "Nested" && e.item === null)).toBe(true);
  expect(activity.some((e) => e.boardName === "X")).toBe(false);

  for (let i = 0; i < 20; i++) await a.call("items.update", { itemId: item.id, name: `Ship ${i}` });
  expect((await overview()).activity).toHaveLength(15);
});

test("cross-account: another account's workspace is not found", async () => {
  const { ws } = await setup();
  const b = await createTestAccount();
  await expect(b.call("workspaces.overview", { workspaceId: ws.id })).rejects.toMatchObject({ code: "not_found" });
});
