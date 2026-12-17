import { expect, test } from "vitest";
import { createTestAccount, type TestAccount } from "./helpers.ts";

test("prefs: standupDays saves sorted and unique, and bad days are refused", async () => {
  const a = await createTestAccount();
  expect((await a.call("prefs.get", {})).standupDays).toEqual([]);
  expect((await a.call("prefs.update", { standupDays: [3, 1, 3] })).standupDays).toEqual([1, 3]);
  expect((await a.call("prefs.get", {})).standupDays).toEqual([1, 3]);
  // Saving something else keeps the days.
  expect((await a.call("prefs.update", { timeZone: "UTC" })).standupDays).toEqual([1, 3]);
  await expect(a.call("prefs.update", { standupDays: [0] })).rejects.toMatchObject({ code: "invalid" });
  await expect(a.call("prefs.update", { standupDays: [8] })).rejects.toMatchObject({ code: "invalid" });
});

const iso = (d: Date) => d.toISOString().slice(0, 10);
const shift = (days: number) => iso(new Date(Date.now() + days * 86_400_000));
const EVERY_DAY = [1, 2, 3, 4, 5, 6, 7];

async function setup(a?: TestAccount) {
  a ??= await createTestAccount();
  await a.call("prefs.update", { timeZone: "UTC" });
  const ws = await a.call("workspaces.create", { name: "Ops" });
  const board = await a.call("boards.create", { workspaceId: ws.id, name: "Launch" });
  const col = (type: string) => board.columns.find((c) => c.type === type && c.scope === "item")!;
  const [owner, status, due] = [col("people"), col("status"), col("date")];
  const labels = status.settings.labels as { id: string; name: string }[];
  const label = (name: string) => labels.find((l) => l.name === name)!.id;
  const mine = (name: string, values: Record<string, unknown> = {}) =>
    a.call("items.create", { boardId: board.id, name, values: { [owner.id]: [a.userId], ...values } });
  const setStatus = (itemId: string, name: string) => a.call("items.update", { itemId, values: { [status.id]: label(name) } });
  return { a, board, owner, status, due, label, mine, setStatus };
}

test("standup: done lists items marked done in the window and still done", async () => {
  const { a, board, mine, setStatus, label, status } = await setup();
  const shipped = await mine("Ship pricing page");
  await setStatus(shipped.id, "Done");
  const reopened = await mine("Reopened");
  await setStatus(reopened.id, "Done");
  await setStatus(reopened.id, "In Progress");
  const undone = await mine("Undone");
  await setStatus(undone.id, "Done");
  const entry = (await a.call("activity.list", { targetId: undone.id })).entries.find((e) => e.action === "items.update")!;
  await a.call("activity.undo", { activityId: entry.id });
  const bulk = await mine("Bulk");
  await a.call("items.bulkUpdate", { itemIds: [bulk.id], values: { [status.id]: label("Done") } });
  const theirs = await a.call("items.create", { boardId: board.id, name: "Not mine" });
  await setStatus(theirs.id, "Done");
  const gone = await mine("Deleted");
  await setStatus(gone.id, "Done");
  await a.call("items.delete", { itemId: gone.id });

  const report = await a.call("myWork.standup", { days: EVERY_DAY });
  expect(report.done.map((d) => d.name).sort()).toEqual(["Bulk", "Ship pricing page"]);
  expect(report.done[0]).toMatchObject({ boardName: "Launch", parentName: null });
  expect(typeof report.done[0]!.doneAt).toBe("string");
  expect(report.from).toBe(shift(-1));
  expect(report.next).toBe(shift(1));
});

test("standup: a past day's report stops at the end of that day", async () => {
  const { a, mine, setStatus } = await setup();
  const item = await mine("Done today");
  await setStatus(item.id, "Done");
  const yesterday = await a.call("myWork.standup", { days: EVERY_DAY, date: shift(-1) });
  expect(yesterday.done).toEqual([]);
});

test("standup: planned holds open items due by the next standup day, overdue ones and Focus; blocked holds On hold", async () => {
  const { a, board, mine, setStatus, due, status, label } = await setup();
  await a.call("columns.update", { columnId: status.id, settings: { holdLabelIds: [label("Stuck")] } });
  await mine("Due tomorrow", { [due.id]: { date: shift(1) } });
  await mine("Overdue", { [due.id]: { date: shift(-3) } });
  await mine("Far away", { [due.id]: { date: shift(30) } });
  // A Timeline running today puts an item in Focus though it ends after the next standup day.
  const timeline = await a.call("columns.create", { boardId: board.id, type: "timeline", title: "Timeline" });
  await mine("Running a month", { [timeline.id]: { from: shift(-2), to: shift(30) } });
  const stuck = await mine("Waiting on legal", { [due.id]: { date: shift(1) } });
  await setStatus(stuck.id, "Stuck");

  const report = await a.call("myWork.standup", { days: EVERY_DAY });
  expect(report.planned.map((p) => p.name)).toEqual(["Overdue", "Due tomorrow", "Running a month"]);
  expect(report.blocked.map((b) => b.name)).toEqual(["Waiting on legal"]);
});

test("standup: days default to prefs; with none set, the window is 7 days", async () => {
  const { a } = await setup();
  expect((await a.call("myWork.standup", {})).from).toBe(shift(-7));
  await a.call("prefs.update", { standupDays: EVERY_DAY });
  expect((await a.call("myWork.standup", {})).from).toBe(shift(-1));
});

test("cross-account: another account's standup holds none of this account's items", async () => {
  const { mine, setStatus } = await setup();
  const item = await mine("Secret");
  await setStatus(item.id, "Done");
  const b = await createTestAccount();
  const report = await b.call("myWork.standup", { days: EVERY_DAY });
  expect([...report.done, ...report.planned, ...report.blocked]).toEqual([]);
});
