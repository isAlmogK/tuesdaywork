import { expect, test } from "vitest";
import { type RunnerDeps, runJobs } from "../src/automations/runner.ts";
import { bus, createTestAccount, db, type TestAccount } from "./helpers.ts";

type Board = { id: string; groups: { id: string; name: string }[]; columns: { id: string; title: string; scope: string; settings: Record<string, unknown> }[] };

async function setup() {
  const a = await createTestAccount();
  const ws = await a.call("workspaces.create", { name: "Sales" });
  const demo = await a.call("boards.create", { workspaceId: ws.id, name: "Demo Request" });
  const pipeline = await a.call("boards.create", { workspaceId: ws.id, name: "Sales Pipeline" });
  const col = (board: Board, title: string) => board.columns.find((c) => c.title === title && c.scope === "item")!;
  const label = (board: Board, title: string, name: string) =>
    (col(board, title).settings as { labels: { id: string; name: string }[] }).labels.find((l) => l.name === name)!.id;
  const run = (over: Partial<RunnerDeps> = {}) => runJobs({ db, bus, ...over }, { accountId: a.accountId, limit: 50, deadlineMs: 10_000 });
  return { a, ws, demo, pipeline, col, label, run };
}
const runsOf = async (a: TestAccount, automationId: string) => (await a.call("automations.runs", { automationId, includeSkipped: true })).runs;

test("Status Done moves the item to Sales Pipeline, where a moved_to_board rule sets its Status", async () => {
  const { a, demo, pipeline, col, label, run } = await setup();
  const moveRule = await a.call("automations.create", {
    boardId: demo.id, trigger: { type: "column_changed", columnId: col(demo, "Status").id, to: label(demo, "Status", "Done") },
    actions: [{ type: "move_to_board", boardId: pipeline.id, groupId: pipeline.groups[0]!.id }],
  });
  const arriveRule = await a.call("automations.create", {
    boardId: pipeline.id, trigger: { type: "moved_to_board" },
    actions: [{ type: "set_column", columnId: col(pipeline, "Status").id, value: label(pipeline, "Status", "In Progress") }],
  });
  const item = await a.call("items.create", { boardId: demo.id, name: "Acme" });
  await a.call("items.update", { itemId: item.id, values: { [col(demo, "Status").id]: label(demo, "Status", "Done") } });
  expect(await run()).toMatchObject({ succeeded: 2, failed: 0 });
  const after = await a.call("items.get", { itemId: item.id });
  expect(after).toMatchObject({ boardId: pipeline.id, groupId: pipeline.groups[0]!.id });
  expect(after.values[col(pipeline, "Status").id]).toBe(label(pipeline, "Status", "In Progress"));
  expect(await runsOf(a, moveRule.id)).toMatchObject([{ status: "succeeded", depth: 1, steps: [{ type: "move_to_board", ok: true }] }]);
  expect(await runsOf(a, arriveRule.id)).toMatchObject([{ status: "succeeded", depth: 2 }]);
  const { entries } = await a.call("activity.list", { targetId: item.id });
  expect(entries.find((e) => e.action === "items.moveToBoard")).toMatchObject({ via: "automation", automationId: moveRule.id });
});

test("two boards that move items back and forth stop at the chain limit", async () => {
  const { a, demo, pipeline, run } = await setup();
  const toPipeline = await a.call("automations.create", { boardId: demo.id, trigger: { type: "moved_to_board" }, actions: [{ type: "move_to_board", boardId: pipeline.id, groupId: pipeline.groups[0]!.id }] });
  const toDemo = await a.call("automations.create", { boardId: pipeline.id, trigger: { type: "moved_to_board" }, actions: [{ type: "move_to_board", boardId: demo.id, groupId: demo.groups[0]!.id }] });
  const item = await a.call("items.create", { boardId: demo.id, name: "Ping" });
  await a.call("items.moveToBoard", { itemId: item.id, boardId: pipeline.id });
  expect(await run()).toMatchObject({ succeeded: 3 });
  expect((await a.call("items.get", { itemId: item.id })).boardId).toBe(demo.id);
  expect((await runsOf(a, toDemo.id)).map((r) => [r.status, r.depth])).toEqual([["succeeded", 3], ["succeeded", 1]]);
  expect((await runsOf(a, toPipeline.id)).map((r) => [r.status, r.reason, r.depth])).toEqual([["skipped", "chain_limit", 4], ["succeeded", null, 2]]);
});

test("create_item makes an item on another board, copying the triggering item's values by column", async () => {
  const { a, demo, pipeline, col, label, run } = await setup();
  await a.call("automations.create", {
    boardId: demo.id, trigger: { type: "item_created" },
    actions: [{ type: "create_item", boardId: pipeline.id, groupId: pipeline.groups[0]!.id, name: "Follow up {item}", copyValues: true, values: { [col(pipeline, "Priority").id]: label(pipeline, "Priority", "Low") } }],
  });
  await a.call("items.create", {
    boardId: demo.id, name: "Acme",
    values: { [col(demo, "Status").id]: label(demo, "Status", "Done"), [col(demo, "Priority").id]: label(demo, "Priority", "High"), [col(demo, "Owner").id]: [a.userId] },
  });
  expect(await run()).toMatchObject({ succeeded: 1 });
  const [made] = (await a.call("items.list", { boardId: pipeline.id })).items;
  expect(made).toMatchObject({ name: "Follow up Acme", groupId: pipeline.groups[0]!.id });
  // Copied by column, and the rule's own values win.
  expect(made!.values).toEqual({
    [col(pipeline, "Status").id]: label(pipeline, "Status", "Done"), [col(pipeline, "Owner").id]: [a.userId], [col(pipeline, "Priority").id]: label(pipeline, "Priority", "Low"),
  });
  expect((await a.call("items.list", { boardId: demo.id })).items.map((i) => i.name)).toEqual(["Acme"]);
});

test("a deleted target board fails the step with not_found; an item that moved away skips its old board's rules", async () => {
  const { a, demo, pipeline, col, label, run } = await setup();
  const moveRule = await a.call("automations.create", {
    boardId: demo.id, trigger: { type: "column_changed", columnId: col(demo, "Status").id }, actions: [{ type: "move_to_board", boardId: pipeline.id, groupId: pipeline.groups[0]!.id }],
  });
  await a.call("boards.delete", { boardId: pipeline.id });
  const item = await a.call("items.create", { boardId: demo.id, name: "Acme" });
  await a.call("items.update", { itemId: item.id, values: { [col(demo, "Status").id]: label(demo, "Status", "Done") } });
  expect(await run()).toMatchObject({ failed: 1, retried: 0 });
  expect(await runsOf(a, moveRule.id)).toMatchObject([{ status: "failed", steps: [{ type: "move_to_board", ok: false, error: { code: "not_found" } }] }]);

  const comment = await a.call("automations.create", { boardId: demo.id, trigger: { type: "item_created" }, actions: [{ type: "post_comment", body: "Hi" }] });
  const archive = await a.call("boards.create", { workspaceId: demo.workspaceId, name: "Archive" });
  const gone = await a.call("items.create", { boardId: demo.id, name: "Moved before the job ran" });
  await a.call("items.moveToBoard", { itemId: gone.id, boardId: archive.id });
  expect(await run()).toMatchObject({ skipped: 1 });
  expect((await runsOf(a, comment.id)).map((r) => [r.status, r.reason, r.itemId])).toEqual([["skipped", "item_moved", gone.id]]);
});
