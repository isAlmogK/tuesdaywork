import { eq } from "drizzle-orm";
import { expect, test, vi } from "vitest";
import { queueDueWork } from "../src/automations/due.ts";
import { runJobs } from "../src/automations/runner.ts";
import { automations, jobs } from "../src/db/schema/automations.ts";
import { bus, createTestAccount, db } from "./helpers.ts";

async function setup(timeZone: string) {
  const a = await createTestAccount();
  await a.call("settings.setTimeZone", { timeZone });
  const ws = await a.call("workspaces.create", { name: "Ops" });
  const board = await a.call("boards.create", { workspaceId: ws.id, name: "Launch" });
  const col = (title: string) => board.columns.find((c) => c.title === title && c.scope === "item")!;
  return { a, board, col };
}
const jobKeys = async (accountId: string) =>
  (await db.select({ key: jobs.idempotencyKey }).from(jobs).where(eq(jobs.accountId, accountId))).map((r) => r.key).sort();
const runAt = (accountId: string, iso: string) =>
  runJobs({ db, bus }, { accountId, limit: 20, deadlineMs: 10_000, now: () => new Date(iso) });

test("a daily schedule queues one job at 09:00 local and moves to the next 09:00 across the DST change", async () => {
  const { a, board } = await setup("America/New_York");
  const rule = await a.call("automations.create", {
    boardId: board.id, trigger: { type: "schedule", every: "day", time: "09:00" }, actions: [{ type: "create_item", groupId: board.groups[0]!.id, name: "Daily check-in" }],
  });
  await db.update(automations).set({ nextRunAt: new Date("2026-03-07T14:00:00Z") }).where(eq(automations.id, rule.id));
  const due = (iso: string) => queueDueWork(db, { accountId: a.accountId, now: new Date(iso) });
  expect(await due("2026-03-07T13:59:00Z")).toBe(0);
  expect(await due("2026-03-07T14:00:30Z")).toBe(1);
  expect((await a.call("automations.get", { automationId: rule.id })).nextRunAt).toBe("2026-03-08T13:00:00.000Z");
  expect(await due("2026-03-07T20:00:00Z")).toBe(0);
  expect(await due("2026-03-08T13:00:30Z")).toBe(1);
  expect(await jobKeys(a.accountId)).toEqual([`${rule.id}:schedule:2026-03-07T14:00:00.000Z`, `${rule.id}:schedule:2026-03-08T13:00:00.000Z`]);
  expect(await runAt(a.accountId, "2026-03-08T13:01:00Z")).toMatchObject({ succeeded: 2 });
  expect((await a.call("items.list", { boardId: board.id })).items.map((i) => i.name)).toEqual(["Daily check-in", "Daily check-in"]);
});

test("a date trigger fires once per date at the rule's local time, and again when the date moves", async () => {
  const { a, board, col } = await setup("Europe/London");
  const dueDate = col("Due date").id;
  const rule = await a.call("automations.create", {
    boardId: board.id, trigger: { type: "date_arrives", columnId: dueDate, offsetDays: -1, time: "09:00" }, actions: [{ type: "post_comment", body: "{item} is due tomorrow" }],
  });
  await db.update(automations).set({ checkedUntil: new Date("2026-10-23T00:00:00Z") }).where(eq(automations.id, rule.id));
  const item = await a.call("items.create", { boardId: board.id, name: "Ship", values: { [dueDate]: { date: "2026-10-25" } } });
  const tick = (iso: string) => queueDueWork(db, { accountId: a.accountId, now: new Date(iso) });
  expect(await tick("2026-10-24T07:59:00Z")).toBe(0); // 08:59 BST
  expect(await tick("2026-10-24T08:01:00Z")).toBe(1); // 09:01 BST
  expect(await tick("2026-10-24T08:03:00Z")).toBe(0);
  await a.call("items.update", { itemId: item.id, values: { [dueDate]: { date: "2026-10-27" } } });
  expect(await tick("2026-10-26T08:59:00Z")).toBe(0); // 08:59 GMT: the clocks went back on the 25th
  expect(await tick("2026-10-26T09:01:00Z")).toBe(1);
  expect(await jobKeys(a.accountId)).toEqual([`${rule.id}:${item.id}:2026-10-25`, `${rule.id}:${item.id}:2026-10-27`].sort());
  expect(await runAt(a.accountId, "2026-10-26T09:02:00Z")).toMatchObject({ succeeded: 2 });
  expect((await a.call("comments.list", { itemId: item.id })).comments.map((c) => c.body)).toEqual(["Ship is due tomorrow", "Ship is due tomorrow"]);
});

test("runJobs queues due work before it claims jobs", async () => {
  const { a, board } = await setup("UTC");
  const rule = await a.call("automations.create", {
    boardId: board.id, trigger: { type: "schedule", every: "hours", hours: 2 }, actions: [{ type: "create_item", groupId: board.groups[0]!.id, name: "Every two hours" }],
  });
  await db.update(automations).set({ nextRunAt: new Date("2026-05-01T10:00:00Z") }).where(eq(automations.id, rule.id));
  expect(await runAt(a.accountId, "2026-05-01T10:00:05Z")).toMatchObject({ succeeded: 1 });
  expect((await a.call("automations.get", { automationId: rule.id })).nextRunAt).toBe("2026-05-01T12:00:05.000Z");
});

test("a rule that can't be scheduled is logged and the team's other due rules still queue", async () => {
  const { a, board } = await setup("UTC");
  const groupId = board.groups[0]!.id;
  const broken = await a.call("automations.create", {
    boardId: board.id, trigger: { type: "schedule", every: "week", days: [1], time: "09:00" }, actions: [{ type: "create_item", groupId, name: "Weekly" }],
  });
  const fine = await a.call("automations.create", {
    boardId: board.id, trigger: { type: "schedule", every: "hours", hours: 1 }, actions: [{ type: "create_item", groupId, name: "Hourly" }],
  });
  const due = new Date("2026-05-01T10:00:00Z");
  // A weekly schedule with no days can't get a next run: nextScheduleRun throws.
  await db.update(automations).set({ nextRunAt: due, trigger: { type: "schedule", every: "week", days: [], time: "09:00" } }).where(eq(automations.id, broken.id));
  await db.update(automations).set({ nextRunAt: due }).where(eq(automations.id, fine.id));
  const error = vi.spyOn(console, "error").mockImplementation(() => undefined);
  expect(await queueDueWork(db, { accountId: a.accountId, now: new Date("2026-05-01T10:00:30Z") })).toBe(1);
  expect(error).toHaveBeenCalledWith("[tuesday] queueing a scheduled automation failed", broken.id, expect.anything());
  error.mockRestore();
  expect(await jobKeys(a.accountId)).toEqual([`${fine.id}:schedule:2026-05-01T10:00:00.000Z`]);
  expect((await a.call("automations.get", { automationId: fine.id })).nextRunAt).toBe("2026-05-01T11:00:30.000Z");
});
