import { expect, test } from "vitest";
import { subitemDoneTest } from "../src/automations/subitems.ts";
import { runAction } from "../src/runtime/run.ts";
import type { TuesdayEvent } from "../src/runtime/types.ts";
import { bus, createTestAccount, db } from "./helpers.ts";

function record(accountId: string) {
  const seen: TuesdayEvent[] = [];
  const off = bus.on((e) => { if (e.accountId === accountId) seen.push(e); });
  return { off, of: (type: string) => seen.filter((e) => e.type === type) };
}

async function setup() {
  const a = await createTestAccount();
  const ws = await a.call("workspaces.create", { name: "Ops" });
  const board = await a.call("boards.create", { workspaceId: ws.id, name: "Launch" });
  const col = (title: string, scope: "item" | "subitem" = "item") => board.columns.find((c) => c.title === title && c.scope === scope)!;
  const label = (title: string, name: string, scope: "item" | "subitem" = "item") =>
    (col(title, scope).settings as { labels: { id: string; name: string }[] }).labels.find((l) => l.name === name)!.id;
  return { a, board, col, label };
}

test("item and comment events carry what rule matching needs", async () => {
  const { a, board, col, label } = await setup();
  const events = record(a.accountId);
  const item = await a.call("items.create", { boardId: board.id, name: "Ship" });
  await a.call("items.update", { itemId: item.id, values: { [col("Status").id]: label("Status", "Done") } });
  const later = await a.call("groups.create", { boardId: board.id, name: "Later" });
  await a.call("items.move", { itemId: item.id, groupId: later.id });
  const comment = await a.call("comments.create", { itemId: item.id, body: "Hi" });
  events.off();
  expect(events.of("item.created")[0]!.payload).toEqual({ itemId: item.id, boardId: board.id, groupId: item.groupId, parentId: null });
  const updated = events.of("item.updated")[0]!.payload;
  expect(updated).toEqual({
    itemId: item.id, boardId: board.id, groupId: item.groupId, parentId: null, changed: [col("Status").id], nameChanged: false,
    changes: { [col("Status").id]: { from: null, to: label("Status", "Done") } }, activityId: expect.any(String),
  });
  expect(events.of("item.moved")[0]!.payload).toMatchObject({ fromGroupId: item.groupId, toGroupId: later.id, activityId: expect.any(String) });
  expect(events.of("comment.created")[0]!.payload).toMatchObject({ commentId: comment.id, itemId: item.id, parentId: null });
  const { entries } = await a.call("activity.list", { targetId: item.id });
  expect(entries.find((e) => e.action === "items.update")!.id).toBe(updated.activityId);
});

test("subitems_done fires when the last open subitem is done or deleted, and not again for no change", async () => {
  const { a, board, col, label } = await setup();
  const status = col("Status", "subitem").id;
  const done = label("Status", "Done", "subitem");
  const parent = await a.call("items.create", { boardId: board.id, name: "Parent" });
  const one = await a.call("items.create", { boardId: board.id, parentId: parent.id, name: "One" });
  const two = await a.call("items.create", { boardId: board.id, parentId: parent.id, name: "Two" });
  const three = await a.call("items.create", { boardId: board.id, parentId: parent.id, name: "Three" });
  const events = record(a.accountId);
  await a.call("items.update", { itemId: one.id, values: { [status]: done } });
  await a.call("items.update", { itemId: two.id, values: { [status]: done } });
  expect(events.of("item.subitems_done")).toHaveLength(0);
  await a.call("items.delete", { itemId: three.id });
  expect(events.of("item.subitems_done").map((e) => e.payload)).toEqual([{ itemId: parent.id, boardId: board.id, parentId: null, activityId: expect.any(String) }]);
  await a.call("items.update", { itemId: two.id, values: { [status]: done } });
  expect(events.of("item.subitems_done")).toHaveLength(1);
  events.off();
});

test("a subitem counts as done with any of the Status column's done labels, or the older single one", () => {
  const labels = [{ id: "w", name: "Working on it", color: "orange" }, { id: "d", name: "Done", color: "green" }, { id: "s", name: "Shipped", color: "green" }];
  const status = (settings: Record<string, unknown>) => ({ id: "st", type: "status", position: 1, settings: { labels, ...settings } });
  const box = { id: "bx", type: "checkbox", position: 2, settings: {} };
  const list = subitemDoneTest([status({ doneLabelIds: ["d", "s"] })])!;
  expect([list({ st: "d" }), list({ st: "s" }), list({ st: "w" }), list({})]).toEqual([true, true, false, false]);
  const single = subitemDoneTest([status({ doneLabelId: "s" })])!;
  expect([single({ st: "s" }), single({ st: "d" })]).toEqual([true, false]);
  // No chosen done label (or an empty list): the Checkbox column decides.
  expect(subitemDoneTest([status({ doneLabelIds: [] }), box])!({ st: "d", bx: true })).toBe(true);
  expect(subitemDoneTest([status({})])).toBeNull();
});

test("without a subitem Status, a checked Checkbox column counts as done", async () => {
  const { a, board, col } = await setup();
  await a.call("columns.delete", { columnId: col("Status", "subitem").id });
  const box = await a.call("columns.create", { boardId: board.id, scope: "subitem", type: "checkbox", title: "Done?" });
  const parent = await a.call("items.create", { boardId: board.id, name: "Parent" });
  const sub = await a.call("items.create", { boardId: board.id, parentId: parent.id, name: "Only" });
  const events = record(a.accountId);
  await a.call("items.update", { itemId: sub.id, values: { [box.id]: true } });
  events.off();
  expect(events.of("item.subitems_done")).toHaveLength(1);
});

test("changes made by an automation carry the rule into the activity log", async () => {
  const { a, board } = await setup();
  const rule = await a.call("automations.create", { boardId: board.id, trigger: { type: "item_created" }, actions: [{ type: "post_comment", body: "x" }] });
  const named = await a.call("automations.create", { boardId: board.id, name: "Tidy", trigger: { type: "item_created" }, actions: [{ type: "post_comment", body: "x" }] });
  const item = await a.call("items.create", { boardId: board.id, name: "Ship" });
  const asRule = (automationId: string) => ({ ...a.actor, via: "automation" as const, automationId, depth: 1 });
  await runAction({ db, bus }, { name: "items.update", input: { itemId: item.id, name: "Shipped" }, accountId: a.accountId, actor: asRule(rule.id) });
  await runAction({ db, bus }, { name: "items.update", input: { itemId: item.id, name: "Shipped!" }, accountId: a.accountId, actor: asRule(named.id) });
  const { entries } = await a.call("activity.list", { targetId: item.id });
  expect(entries.slice(0, 2).map((e) => [e.via, e.automationId, e.automationLabel])).toEqual([
    ["automation", named.id, "Tidy"],
    ["automation", rule.id, "When an item is created, post a comment"],
  ]);
  expect(entries.find((e) => e.action === "items.create")).toMatchObject({ automationId: null, automationLabel: null });
});

test("runAction reports how many jobs a change queued, only when it queued some", async () => {
  const { a, board } = await setup();
  const counts: number[] = [];
  const run = (name: string, input: unknown) => runAction({ db, bus }, { name, input, accountId: a.accountId, actor: a.actor }, { onJobsQueued: (n) => counts.push(n) });
  await run("items.create", { boardId: board.id, name: "No rules yet" });
  await run("boards.get", { boardId: board.id });
  expect(counts).toEqual([]);
  for (const body of ["one", "two"]) {
    await a.call("automations.create", { boardId: board.id, trigger: { type: "item_created" }, actions: [{ type: "post_comment", body }] });
  }
  const item = (await run("items.create", { boardId: board.id, name: "Ship" })) as { id: string };
  await run("items.update", { itemId: item.id, name: "Shipped" });
  expect(counts).toEqual([2]);
});
