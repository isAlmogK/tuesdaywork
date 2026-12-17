import { expect, test } from "vitest";
import { localDay } from "../src/my-work/days.ts";
import { createTestAccount, type TestAccount } from "./helpers.ts";

/** A folder holding one new board (Owner, Status, Due date and Priority columns), and that board's columns. */
async function setup(a?: TestAccount) {
  a ??= await createTestAccount();
  const ws = await a.call("workspaces.create", { name: "Ops" });
  const folder = await a.call("folders.create", { workspaceId: ws.id, name: "Plans" });
  const board = await a.call("boards.create", { workspaceId: ws.id, name: "Launch", folderId: folder.id });
  const { columns } = await a.call("boards.get", { boardId: board.id });
  const item = (type: string) => columns.find((c) => c.scope === "item" && c.type === type)!;
  const status = item("status");
  const labels = status.settings.labels as { id: string; name: string; color: string }[];
  const label = (name: string) => labels.find((l) => l.name === name)!.id;
  const summary = async () => (await a.call("folders.get", { folderId: folder.id })).boards[0]!;
  return { a, ws, folder, board, status, due: item("date"), label, summary };
}

test("status counts each label of the first Status column, in label order, and items without one", async () => {
  const { a, board, status, label, summary } = await setup();
  await a.call("items.create", { boardId: board.id, name: "One", values: { [status.id]: label("Done") } });
  await a.call("items.create", { boardId: board.id, name: "Two", values: { [status.id]: label("Done") } });
  await a.call("items.create", { boardId: board.id, name: "Three", values: { [status.id]: label("Stuck") } });
  await a.call("items.create", { boardId: board.id, name: "Four" });

  const s = await summary();
  expect(s.itemCount).toBe(4);
  expect(s.status).toEqual({
    columnId: status.id,
    labels: [
      { id: label("To Do"), name: "To Do", color: "blue", count: 0 },
      { id: label("In Progress"), name: "In Progress", color: "orange", count: 0 },
      { id: label("Stuck"), name: "Stuck", color: "red", count: 1 },
      { id: label("Backlog"), name: "Backlog", color: "gray", count: 0 },
      { id: label("Done"), name: "Done", color: "green", count: 2 },
    ],
    none: 1,
  });
});

test("a value naming a deleted label counts as without status", async () => {
  const { a, board, status, label, summary } = await setup();
  const keep = [{ id: label("Done"), name: "Done", color: "green" }];
  await a.call("items.create", { boardId: board.id, name: "Was stuck", values: { [status.id]: label("Stuck") } });
  await a.call("columns.update", { columnId: status.id, settings: { labels: keep } });
  const s = await summary();
  expect(s.status!.labels).toEqual([{ ...keep[0], count: 0 }]);
  expect(s.status!.none).toBe(1);
});

test("subitems and deleted items are not counted", async () => {
  const { a, board, status, label, summary } = await setup();
  const parent = await a.call("items.create", { boardId: board.id, name: "Parent", values: { [status.id]: label("Done") } });
  await a.call("items.create", { boardId: board.id, parentId: parent.id, name: "Child" });
  const gone = await a.call("items.create", { boardId: board.id, name: "Gone", values: { [status.id]: label("Stuck") } });
  await a.call("items.delete", { itemId: gone.id });
  const s = await summary();
  expect(s.itemCount).toBe(1);
  expect(s.status!.labels.map((l) => l.count)).toEqual([0, 0, 0, 0, 1]);
  expect(s.status!.none).toBe(0);
});

test("a board without a Status column has no status", async () => {
  const { a, board, status, summary } = await setup();
  await a.call("items.create", { boardId: board.id, name: "One" });
  await a.call("columns.delete", { columnId: status.id });
  expect((await summary()).status).toBeNull();
});

test("overdue: not done, dated before today; done items and future dates don't count", async () => {
  const { a, board, status, due, label, summary } = await setup();
  await a.call("items.create", { boardId: board.id, name: "Late", values: { [due.id]: { date: "2020-01-02" } } });
  await a.call("items.create", { boardId: board.id, name: "Late and stuck", values: { [due.id]: { date: "2020-01-02" }, [status.id]: label("Stuck") } });
  await a.call("items.create", { boardId: board.id, name: "Late but done", values: { [due.id]: { date: "2020-01-02" }, [status.id]: label("Done") } });
  await a.call("items.create", { boardId: board.id, name: "Later", values: { [due.id]: { date: "2099-01-02" } } });
  await a.call("items.create", { boardId: board.id, name: "No date" });
  expect((await summary()).overdue).toBe(2);
});

test("overdue reads the first Timeline's end when the board has no Date column", async () => {
  const { a, board, due, summary } = await setup();
  await a.call("columns.delete", { columnId: due.id });
  const timeline = await a.call("columns.create", { boardId: board.id, type: "timeline", title: "Timeline" });
  await a.call("items.create", { boardId: board.id, name: "Ended", values: { [timeline.id]: { from: "2020-01-01", to: "2020-01-05" } } });
  await a.call("items.create", { boardId: board.id, name: "Running", values: { [timeline.id]: { from: "2020-01-01", to: "2099-01-05" } } });
  expect((await summary()).overdue).toBe(1);
});

test("on a board with a Date and a Timeline, an item with no Date is overdue by its Timeline's end", async () => {
  const { a, board, due, summary } = await setup();
  const timeline = await a.call("columns.create", { boardId: board.id, type: "timeline", title: "Timeline" });
  const ended = { [timeline.id]: { from: "2020-01-01", to: "2020-01-05" } };
  await a.call("items.create", { boardId: board.id, name: "Ended", values: ended });
  await a.call("items.create", { boardId: board.id, name: "Due later", values: { ...ended, [due.id]: { date: "2099-01-02" } } });
  expect((await summary()).overdue).toBe(1);
});

test("a Date column with highlightOverdue off counts no overdue items", async () => {
  const { a, board, due, summary } = await setup();
  await a.call("items.create", { boardId: board.id, name: "Late", values: { [due.id]: { date: "2020-01-02" } } });
  await a.call("columns.update", { columnId: due.id, settings: { highlightOverdue: false } });
  expect((await summary()).overdue).toBe(0);
});

test("today is the caller's day: a date that is today in Pago Pago is past in Kiritimati", async () => {
  // UTC−11 and UTC+14 are 25 hours apart, so Kiritimati's day is always after Pago Pago's.
  const { a, board, due, summary } = await setup();
  await a.call("items.create", { boardId: board.id, name: "Today there", values: { [due.id]: { date: localDay(new Date(), "Pacific/Pago_Pago") } } });
  await a.call("prefs.update", { timeZone: "Pacific/Pago_Pago" });
  expect((await summary()).overdue).toBe(0);
  await a.call("prefs.update", { timeZone: "Pacific/Kiritimati" });
  expect((await summary()).overdue).toBe(1);
});

test("cross-account: another account can't read a folder's board summaries", async () => {
  const { folder } = await setup();
  const b = await createTestAccount();
  await expect(b.call("folders.get", { folderId: folder.id })).rejects.toMatchObject({ code: "not_found" });
});

test("done, stuck and due this week (today through Sunday, not done, not overdue)", async () => {
  const { a, board, status, due, label, summary } = await setup();
  await a.call("prefs.update", { timeZone: "UTC" });
  const today = localDay(new Date(), "UTC");
  await a.call("items.create", { boardId: board.id, name: "Done today", values: { [status.id]: label("Done"), [due.id]: { date: today } } });
  await a.call("items.create", { boardId: board.id, name: "Stuck", values: { [status.id]: label("Stuck") } });
  await a.call("items.create", { boardId: board.id, name: "Due today", values: { [due.id]: { date: today } } });
  await a.call("items.create", { boardId: board.id, name: "Late", values: { [due.id]: { date: "2020-01-02" } } });
  await a.call("items.create", { boardId: board.id, name: "Far", values: { [due.id]: { date: "2099-01-02" } } });
  expect(await summary()).toMatchObject({ done: 1, stuck: 1, dueThisWeek: 1, overdue: 1 });
});

test("a red label chosen as Done isn't stuck; without a Status column nothing is done or stuck", async () => {
  const { a, board, status, label, summary } = await setup();
  await a.call("items.create", { boardId: board.id, name: "Red done", values: { [status.id]: label("Stuck") } });
  expect(await summary()).toMatchObject({ done: 0, stuck: 1 });
  await a.call("columns.update", { columnId: status.id, settings: { doneLabelIds: [label("Stuck")] } });
  expect(await summary()).toMatchObject({ done: 1, stuck: 0 });
  await a.call("columns.delete", { columnId: status.id });
  expect(await summary()).toMatchObject({ done: 0, stuck: 0 });
});

test("overdue follows the board's ranked date column", async () => {
  const { a, board, due, summary } = await setup();
  const end = await a.call("columns.create", { boardId: board.id, type: "date", title: "End Date" });
  // Due date is in the future, End Date has passed.
  await a.call("items.create", { boardId: board.id, name: "Late", values: { [due.id]: { date: "2099-01-01" }, [end.id]: { date: "2020-01-01" } } });
  expect((await summary()).overdue).toBe(0);
  await a.call("columns.update", { columnId: end.id, settings: { myWorkDateRank: 1 } });
  expect((await summary()).overdue).toBe(1);
});
