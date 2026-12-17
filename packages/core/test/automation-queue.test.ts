import { eq } from "drizzle-orm";
import { expect, test, vi } from "vitest";
import type { ActionInput } from "../src/actions/index.ts";
import { queueAutomations } from "../src/automations/queue.ts";
import { automationRuns, type JobPayload, jobs } from "../src/db/schema/automations.ts";
import { runAction } from "../src/runtime/run.ts";
import { withAccount } from "../src/runtime/tenant.ts";
import { bus, createTestAccount, db } from "./helpers.ts";

async function setup() {
  const a = await createTestAccount();
  const ws = await a.call("workspaces.create", { name: "Ops" });
  const board = await a.call("boards.create", { workspaceId: ws.id, name: "Launch" });
  const col = (title: string, scope: "item" | "subitem" = "item") => board.columns.find((c) => c.title === title && c.scope === scope)!;
  const label = (title: string, name: string, scope: "item" | "subitem" = "item") =>
    (col(title, scope).settings as { labels: { id: string; name: string }[] }).labels.find((l) => l.name === name)!.id;
  const done = await a.call("groups.create", { boardId: board.id, name: "Done" });
  const make = (trigger: ActionInput<"automations.create">["trigger"], enabled = true) =>
    a.call("automations.create", { boardId: board.id, trigger, enabled, actions: [{ type: "post_comment", body: "x" }] });
  return { a, board, col, label, done, make };
}
// Every job here is kind "automation", so its payload is a JobPayload.
const jobsOf = async (accountId: string) =>
  (await db.select().from(jobs).where(eq(jobs.accountId, accountId))) as (typeof jobs.$inferSelect & { payload: JobPayload })[];

test("a matching change queues one job in the same transaction; other values don't", async () => {
  const { a, board, col, label, done } = await setup();
  const rule = await a.call("automations.create", {
    boardId: board.id, trigger: { type: "column_changed", columnId: col("Status").id, to: label("Status", "Done") }, actions: [{ type: "move_to_group", groupId: done.id }],
  });
  const item = await a.call("items.create", { boardId: board.id, name: "Ship" });
  await a.call("items.update", { itemId: item.id, values: { [col("Status").id]: label("Status", "Stuck") } });
  expect(await jobsOf(a.accountId)).toEqual([]);
  await a.call("items.update", { itemId: item.id, values: { [col("Status").id]: label("Status", "Done") } });
  const [job] = await jobsOf(a.accountId);
  expect(job).toMatchObject({ kind: "automation", status: "queued", attempts: 0, payload: { automationId: rule.id, itemId: item.id, depth: 1, steps: [], event: { type: "item.updated" } } });
  expect(job!.idempotencyKey).toBe(`${rule.id}:${item.id}:${String(job!.payload.event.payload.activityId)}`);
});

test("each item trigger queues; subitem changes and switched-off rules don't", async () => {
  const { a, board, col, label, done, make } = await setup();
  const created = await make({ type: "item_created" });
  const moved = await make({ type: "moved_to_group", groupId: done.id });
  const commented = await make({ type: "comment_added" });
  const subsDone = await make({ type: "subitems_done" });
  const statusRule = await make({ type: "column_changed", columnId: col("Status").id });
  const off = await make({ type: "item_created" }, false);
  const item = await a.call("items.create", { boardId: board.id, name: "Ship" });
  const sub = await a.call("items.create", { boardId: board.id, parentId: item.id, name: "Sub" });
  await a.call("items.move", { itemId: item.id, groupId: done.id });
  await a.call("comments.create", { itemId: item.id, body: "Hi" });
  await a.call("items.update", { itemId: sub.id, values: { [col("Status", "subitem").id]: label("Status", "Done", "subitem") } });
  const all = await jobsOf(a.accountId);
  const count = (ruleId: string) => all.filter((j) => j.payload.automationId === ruleId).length;
  expect([count(created.id), count(moved.id), count(commented.id), count(subsDone.id), count(statusRule.id), count(off.id)]).toEqual([1, 1, 1, 1, 0, 0]);
  expect(all.every((j) => j.payload.itemId === item.id)).toBe(true);
});

test("the same event twice queues one job", async () => {
  const { a, board, make } = await setup();
  await make({ type: "item_created" });
  const item = await a.call("items.create", { boardId: board.id, name: "Ship" });
  const event = { type: "item.created", accountId: a.accountId, actor: a.actor, payload: { itemId: item.id, boardId: board.id, groupId: item.groupId, parentId: null } };
  expect(await withAccount(db, a.accountId, (tx) => queueAutomations(tx, a.accountId, [event]))).toBe(0);
  expect(await jobsOf(a.accountId)).toHaveLength(1);
});

test("an automation's change queues depth + 1; past depth 3 it records chain_limit and queues nothing", async () => {
  const { a, board, make } = await setup();
  const rule = await make({ type: "item_created" });
  const actor = (depth: number) => ({ ...a.actor, via: "automation" as const, automationId: rule.id, depth });
  await runAction({ db, bus }, { name: "items.create", input: { boardId: board.id, name: "Depth 2" }, accountId: a.accountId, actor: actor(2) });
  expect((await jobsOf(a.accountId)).map((j) => j.payload.depth)).toEqual([3]);
  await runAction({ db, bus }, { name: "items.create", input: { boardId: board.id, name: "Depth 3" }, accountId: a.accountId, actor: actor(3) });
  expect(await jobsOf(a.accountId)).toHaveLength(1);
  expect(await db.select().from(automationRuns).where(eq(automationRuns.automationId, rule.id))).toMatchObject([{ status: "skipped", reason: "chain_limit", depth: 4 }]);
});

test("a failing queue rolls back only its savepoint and never blocks the change", async () => {
  const { a, board, make } = await setup();
  const rule = await make({ type: "item_created" });
  const errors = vi.spyOn(console, "error").mockImplementation(() => undefined);
  const item = (await runAction({
    db, bus,
    queueAutomations: async (tx, accountId) => {
      await tx.insert(jobs).values({ accountId, kind: "automation", idempotencyKey: "half", payload: { automationId: rule.id, itemId: null, event: { type: "x", payload: {} }, depth: 1, steps: [] } });
      throw new Error("queue down");
    },
  }, { name: "items.create", input: { boardId: board.id, name: "Still saved" }, accountId: a.accountId, actor: a.actor })) as { id: string };
  expect((await a.call("items.get", { itemId: item.id })).name).toBe("Still saved");
  expect(await jobsOf(a.accountId)).toEqual([]);
  expect(errors).toHaveBeenCalledWith("[tuesday] queueing automations failed; the change itself was saved", expect.any(Error));
  errors.mockRestore();
});

test("a form rule queues only for items its form made; a plain item_created rule queues for every item", async () => {
  const { a, board, make } = await setup();
  const form = await a.call("forms.create", { boardId: board.id, title: "Demo Request", questions: [{ columnId: "name", label: "Company", required: true }] });
  const any = await make({ type: "item_created" });
  const fromForm = await make({ type: "item_created", formId: form.id });
  const viaForm = (await runAction({ db, bus }, {
    name: "items.create", input: { boardId: board.id, name: "Acme" }, accountId: a.accountId, actor: { ...a.actor, via: "form", formId: form.id },
  })) as { id: string };
  const byHand = await a.call("items.create", { boardId: board.id, name: "Typed in" });
  const queued = (await jobsOf(a.accountId)).map((j) => [j.payload.automationId, j.payload.itemId]);
  expect(queued).toEqual(expect.arrayContaining([[any.id, viaForm.id], [fromForm.id, viaForm.id], [any.id, byHand.id]]));
  expect(queued).toHaveLength(3);
});

test("a move to another board queues the target board's moved_to_board rules at depth + 1, filtered by source board", async () => {
  const { a, board } = await setup();
  const sales = await a.call("boards.create", { workspaceId: board.workspaceId, name: "Sales Pipeline" });
  const archive = await a.call("boards.create", { workspaceId: board.workspaceId, name: "Archive" });
  const arrive = (fromBoardId?: string) => a.call("automations.create", {
    boardId: sales.id, trigger: { type: "moved_to_board", ...(fromBoardId ? { fromBoardId } : {}) }, actions: [{ type: "post_comment", body: "x" }],
  });
  const anywhere = await arrive();
  const fromLaunch = await arrive(board.id);
  await arrive(archive.id);
  // A rule on the source board doesn't fire for the move.
  await a.call("automations.create", { boardId: board.id, trigger: { type: "moved_to_board" }, actions: [{ type: "post_comment", body: "x" }] });
  const item = await a.call("items.create", { boardId: board.id, name: "Acme" });
  const asRule = { ...a.actor, via: "automation" as const, automationId: anywhere.id, depth: 2 };
  await runAction({ db, bus }, { name: "items.moveToBoard", input: { itemId: item.id, boardId: sales.id }, accountId: a.accountId, actor: asRule });
  const jobs = await jobsOf(a.accountId);
  expect(jobs.map((j) => j.payload.automationId).sort()).toEqual([anywhere.id, fromLaunch.id].sort());
  for (const job of jobs) {
    expect(job.payload).toMatchObject({ itemId: item.id, depth: 3, event: { type: "item.moved_to_board", payload: { fromBoardId: board.id, boardId: sales.id } } });
    expect(job.idempotencyKey).toBe(`${job.payload.automationId}:${item.id}:${String(job.payload.event.payload.activityId)}`);
  }
  // One more hop is past the chain limit: recorded as skipped, not queued.
  const next = await a.call("items.create", { boardId: board.id, name: "Globex" });
  await runAction({ db, bus }, { name: "items.moveToBoard", input: { itemId: next.id, boardId: sales.id }, accountId: a.accountId, actor: { ...asRule, depth: 3 } });
  const runs = await db.select().from(automationRuns).where(eq(automationRuns.itemId, next.id));
  expect(runs.map((r) => [r.automationId, r.status, r.reason, r.depth]).sort()).toEqual([[anywhere.id, "skipped", "chain_limit", 4], [fromLaunch.id, "skipped", "chain_limit", 4]].sort());
});
