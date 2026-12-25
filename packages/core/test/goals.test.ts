import { expect, test } from "vitest";
import { addDays, localDay } from "../src/my-work/days.ts";
import { createTestAccount, type TestAccount } from "./helpers.ts";

type Labelled = { id: string; name: string };
const today = () => localDay(new Date(), "UTC");

async function setup(a?: TestAccount) {
  a ??= await createTestAccount();
  const ws = await a.call("workspaces.create", { name: "Ops" });
  const goals = await a.call("boards.create", { workspaceId: ws.id, name: "Goals", template: "goals" });
  const goalCol = goals.columns.find((c) => c.type === "goal" && c.scope === "item")!;
  const targetCol = goals.columns.find((c) => c.type === "goal" && c.scope === "subitem")!;
  const dueCol = goals.columns.find((c) => c.type === "date" && c.scope === "item")!;
  const subDueCol = goals.columns.find((c) => c.type === "date" && c.scope === "subitem")!;
  const work = await a.call("boards.create", { workspaceId: ws.id, name: "Launch" });
  const status = work.columns.find((c) => c.scope === "item" && c.type === "status")!;
  const priority = work.columns.find((c) => c.scope === "item" && c.type === "priority")!;
  const label = (name: string) => (status.settings.labels as Labelled[]).find((l) => l.name === name)!.id;
  const prio = (name: string) => (priority.settings.labels as Labelled[]).find((l) => l.name === name)!.id;
  const tasks = work.groups[0]!;
  const later = await a.call("groups.create", { boardId: work.id, name: "Later" });
  const task = (name: string, values: Record<string, unknown> = {}, groupId = tasks.id) =>
    a.call("items.create", { boardId: work.id, groupId, name, values });
  const goal = (name: string, value: unknown, extra: Record<string, unknown> = {}) =>
    a.call("items.create", { boardId: goals.id, name, values: { [goalCol.id]: value, ...extra } });
  /** A subitem of a goal, with its own Goal value (a target) when given. */
  const target = (parentId: string, name: string, value?: unknown, extra: Record<string, unknown> = {}) =>
    a.call("items.create", { boardId: goals.id, parentId, name, values: { ...(value === undefined ? {} : { [targetCol.id]: value }), ...extra } });
  const progress = async () => (await a.call("goals.progress", { boardId: goals.id })).goals;
  const one = async (itemId: string) => (await progress()).find((g) => g.itemId === itemId)!;
  return { a, ws, goals, goalCol, targetCol, dueCol, subDueCol, work, status, priority, label, prio, tasks, later, task, goal, target, progress, one };
}

test("the goals template makes a Goals group with Owner, Progress (goal) and Due date, and opens on the Goals view", async () => {
  const { a, ws, goals } = await setup();
  expect(goals.groups.map((g) => g.name)).toEqual(["Goals"]);
  expect(goals.views).toEqual(["goals"]);
  expect(goals.columns.filter((c) => c.scope === "item").map((c) => [c.title, c.type])).toEqual([
    ["Owner", "people"], ["Progress", "goal"], ["Due date", "date"],
  ]);
  expect(goals.columns.filter((c) => c.scope === "subitem").map((c) => [c.title, c.type])).toEqual([
    ["Owner", "people"], ["Status", "status"], ["Progress", "goal"], ["Due date", "date"],
  ]);
  const plain = await a.call("boards.create", { workspaceId: ws.id, name: "Plain" });
  expect(plain.views).toEqual([]);
  expect(plain.columns.filter((c) => c.scope === "subitem").map((c) => c.type)).toEqual(["people", "status", "date"]);
  // Goals is an added view like calendar and timeline, first in tab order.
  expect((await a.call("boards.update", { boardId: plain.id, views: ["timeline", "goals"] })).views).toEqual(["goals", "timeline"]);
});

test("board_done counts done top-level items over all of them, and narrows to a group", async () => {
  const s = await setup();
  await s.task("A", { [s.status.id]: s.label("Done") });
  const b = await s.task("B", { [s.status.id]: s.label("Stuck") });
  await s.task("C");
  await s.task("D", { [s.status.id]: s.label("Done") }, s.later.id);
  await s.a.call("items.create", { boardId: s.work.id, parentId: b.id, name: "sub" });
  const all = await s.goal("Ship", { measure: { kind: "board_done", boardId: s.work.id } });
  const group = await s.goal("Ship later", { measure: { kind: "board_done", boardId: s.work.id, groupId: s.later.id } });
  const g = await s.one(all.id);
  expect(g).toMatchObject({ kind: "board_done", current: 2, target: 4, start: 0, ratio: 0.5, done: false, problem: null });
  expect(g.source).toMatchObject({ boardId: s.work.id, boardName: "Launch", groupName: null });
  expect(await s.one(group.id)).toMatchObject({ current: 1, target: 1, ratio: 1, done: true, status: "achieved", source: { groupName: "Later" } });
});

test("board_done on a board without a Status column answers no_status_column", async () => {
  const s = await setup();
  const bare = await s.a.call("boards.create", { workspaceId: s.ws.id, name: "Bare", template: "goals" });
  const g = await s.goal("x", { measure: { kind: "board_done", boardId: bare.id } });
  expect(await s.one(g.id)).toMatchObject({ problem: "no_status_column", status: null, current: null, ratio: null });
});

test("count with no where, and with a Status, Priority, Dropdown and Checkbox where", async () => {
  const s = await setup();
  const dropdown = await s.a.call("columns.create", {
    boardId: s.work.id, type: "dropdown", title: "Kind",
    settings: { options: [{ id: "o1", name: "Bug", color: "red" }, { id: "o2", name: "Idea", color: "blue" }, { id: "o3", name: "Chore", color: "gray" }] },
  });
  const check = await s.a.call("columns.create", { boardId: s.work.id, type: "checkbox", title: "Signed" });
  await s.task("A", { [s.status.id]: s.label("Done"), [s.priority.id]: s.prio("High"), [dropdown.id]: ["o1"], [check.id]: true });
  await s.task("B", { [s.status.id]: s.label("Stuck"), [s.priority.id]: s.prio("High"), [dropdown.id]: ["o2", "o3"] });
  await s.task("C", { [check.id]: true });
  const every = await s.goal("all", { measure: { kind: "count", boardId: s.work.id }, target: 10 });
  const byStatus = await s.goal("st", { measure: { kind: "count", boardId: s.work.id, where: { columnId: s.status.id, values: [s.label("Done"), s.label("Stuck")] } }, target: 4 });
  const byPrio = await s.goal("pr", { measure: { kind: "count", boardId: s.work.id, where: { columnId: s.priority.id, values: [s.prio("High")] } }, target: 2 });
  const byDrop = await s.goal("dd", { measure: { kind: "count", boardId: s.work.id, where: { columnId: dropdown.id, values: ["o1", "o3"] } }, target: 4 });
  const byCheck = await s.goal("cb", { measure: { kind: "count", boardId: s.work.id, where: { columnId: check.id, checked: true } }, target: 4 });
  expect(await s.one(every.id)).toMatchObject({ current: 3, target: 10, ratio: 0.3 });
  expect(await s.one(byStatus.id)).toMatchObject({ current: 2, ratio: 0.5, source: { whereText: "Status is Done or Stuck" } });
  expect(await s.one(byPrio.id)).toMatchObject({ current: 2, done: true, status: "achieved" });
  expect(await s.one(byDrop.id)).toMatchObject({ current: 2, source: { whereText: "Kind is Bug or Chore" } });
  expect(await s.one(byCheck.id)).toMatchObject({ current: 2, source: { whereText: "Signed is checked" } });
});

test("sum adds a Numbers and a Rating column, honours where and the group, and carries the unit", async () => {
  const s = await setup();
  const amount = await s.a.call("columns.create", { boardId: s.work.id, type: "numbers", title: "Amount", settings: { unit: "$", unitPosition: "left" } });
  const stars = await s.a.call("columns.create", { boardId: s.work.id, type: "rating", title: "Stars" });
  await s.task("A", { [amount.id]: 100, [stars.id]: 4, [s.status.id]: s.label("Done") });
  await s.task("B", { [amount.id]: 50.5, [stars.id]: 2 });
  await s.task("C", { [amount.id]: 1000 }, s.later.id);
  const total = await s.goal("rev", { measure: { kind: "sum", boardId: s.work.id, columnId: amount.id }, target: 2301 });
  const won = await s.goal("won", { measure: { kind: "sum", boardId: s.work.id, columnId: amount.id, where: { columnId: s.status.id, values: [s.label("Done")] } }, target: 200 });
  const inGroup = await s.goal("tasks", { measure: { kind: "sum", boardId: s.work.id, groupId: s.tasks.id, columnId: amount.id }, target: 301 });
  const rating = await s.goal("stars", { measure: { kind: "sum", boardId: s.work.id, columnId: stars.id }, target: 12 });
  expect(await s.one(total.id)).toMatchObject({ current: 1150.5, target: 2301, ratio: 0.5, unit: "$", unitPosition: "left", source: { columnTitle: "Amount" } });
  expect(await s.one(won.id)).toMatchObject({ current: 100, ratio: 0.5 });
  expect(await s.one(inGroup.id)).toMatchObject({ current: 150.5, ratio: 0.5, source: { groupName: s.tasks.name } });
  expect(await s.one(rating.id)).toMatchObject({ current: 6, ratio: 0.5, unit: null, source: { columnTitle: "Stars" } });
});

test("item is done by the board's done rule, or by where when given", async () => {
  const s = await setup();
  const launch = await s.task("Launch", { [s.status.id]: s.label("Stuck") });
  const plain = await s.goal("p", { measure: { kind: "item", itemId: launch.id } });
  const matched = await s.goal("w", { measure: { kind: "item", itemId: launch.id, where: { columnId: s.status.id, values: [s.label("Stuck")] } } });
  expect(await s.one(plain.id)).toMatchObject({ kind: "item", current: 0, target: 1, done: false, source: { itemName: "Launch", boardName: "Launch" } });
  expect(await s.one(matched.id)).toMatchObject({ current: 1, done: true, status: "achieved" });
  await s.a.call("items.update", { itemId: launch.id, values: { [s.status.id]: s.label("Done") } });
  expect(await s.one(plain.id)).toMatchObject({ current: 1, done: true });
});

test("subitems counts the goal item's own done subitems", async () => {
  const s = await setup();
  const subStatus = s.goals.columns.find((c) => c.scope === "subitem" && c.type === "status")!;
  const done = (subStatus.settings.labels as Labelled[]).find((l) => l.name === "Done")!.id;
  const g = await s.goal("Hire", { measure: { kind: "subitems" } });
  for (const [name, values] of [["one", { [subStatus.id]: done }], ["two", {}], ["three", { [subStatus.id]: done }], ["four", {}]] as const) {
    await s.a.call("items.create", { boardId: s.goals.id, parentId: g.id, name, values });
  }
  expect(await s.one(g.id)).toMatchObject({ kind: "subitems", current: 2, target: 4, ratio: 0.5 });
});

test("manual reports the value's current, target, start and unit", async () => {
  const s = await setup();
  const g = await s.goal("Churn", { measure: { kind: "manual", current: 6 }, target: 2, start: 10, unit: "%" });
  expect(await s.one(g.id)).toMatchObject({ kind: "manual", current: 6, target: 2, start: 10, ratio: 0.5, unit: "%", unitPosition: "right", problem: null });
});

test("a deleted source answers source_missing or column_missing, and the row can still be renamed", async () => {
  const s = await setup();
  const other = await s.a.call("boards.create", { workspaceId: s.ws.id, name: "Old" });
  const amount = await s.a.call("columns.create", { boardId: s.work.id, type: "numbers", title: "Amount" });
  const launch = await s.task("Launch");
  const onBoard = await s.goal("b", { measure: { kind: "board_done", boardId: other.id } });
  const onGroup = await s.goal("g", { measure: { kind: "board_done", boardId: s.work.id, groupId: s.later.id } });
  const onItem = await s.goal("i", { measure: { kind: "item", itemId: launch.id } });
  const onColumn = await s.goal("c", { measure: { kind: "sum", boardId: s.work.id, columnId: amount.id }, target: 10 });
  await s.a.call("boards.delete", { boardId: other.id });
  await s.a.call("groups.delete", { groupId: s.later.id });
  await s.a.call("items.delete", { itemId: launch.id });
  await s.a.call("columns.delete", { columnId: amount.id });
  for (const g of [onBoard, onGroup, onItem]) expect(await s.one(g.id)).toMatchObject({ problem: "source_missing", status: null, ratio: null });
  expect(await s.one(onColumn.id)).toMatchObject({ problem: "column_missing", status: null });
  const renamed = await s.a.call("items.update", { itemId: onBoard.id, name: "Renamed", values: { [s.dueCol.id]: { date: "2030-01-01" } } });
  expect(renamed.name).toBe("Renamed");
});

test("status: achieved, overdue, on track and behind by pace, and an override", async () => {
  const s = await setup();
  const created = await s.a.call("columns.create", { boardId: s.goals.id, type: "created", title: "Created" });
  const t = today();
  const span = { [s.dueCol.id]: { date: addDays(t, 50) }, [created.id]: addDays(t, -50) };
  const achieved = await s.goal("a", { measure: { kind: "manual", current: 12 }, target: 10 });
  const overdue = await s.goal("o", { measure: { kind: "manual", current: 1 }, target: 10 }, { [s.dueCol.id]: { date: addDays(t, -5) } });
  const onTrack = await s.goal("t", { measure: { kind: "manual", current: 5 }, target: 10 }, span);
  const behind = await s.goal("b", { measure: { kind: "manual", current: 2 }, target: 10 }, span);
  const dropped = await s.goal("d", { measure: { kind: "manual", current: 2 }, target: 10, status: "dropped" }, span);
  const noDate = await s.goal("n", { measure: { kind: "manual", current: 2 }, target: 10 });
  expect(await s.one(achieved.id)).toMatchObject({ done: true, status: "achieved", statusAuto: true });
  expect(await s.one(overdue.id)).toMatchObject({ status: "overdue", due: addDays(t, -5) });
  const ok = await s.one(onTrack.id);
  expect(ok).toMatchObject({ status: "on_track", statusAuto: true, due: addDays(t, 50) });
  expect(ok.expected).toBeGreaterThan(0.45);
  expect(ok.expected).toBeLessThan(0.55);
  expect(await s.one(behind.id)).toMatchObject({ status: "behind" });
  expect(await s.one(dropped.id)).toMatchObject({ status: "dropped", statusAuto: false });
  expect(await s.one(noDate.id)).toMatchObject({ status: null, expected: null, due: null });
});

test("write checks: target rules, start, where column type and labels, unknown ids", async () => {
  const s = await setup();
  const text = await s.a.call("columns.create", { boardId: s.work.id, type: "text", title: "Notes" });
  const bad = [
    { measure: { kind: "count", boardId: s.work.id } },
    { measure: { kind: "board_done", boardId: s.work.id }, target: 5 },
    { measure: { kind: "manual", current: 1 }, target: 3, start: 3 },
    { measure: { kind: "manual", current: 1 }, target: 0 },
    { measure: { kind: "board_done", boardId: s.work.id }, unit: "$" },
    { measure: { kind: "count", boardId: s.work.id, where: { columnId: text.id, values: ["x"] } }, target: 3 },
    { measure: { kind: "count", boardId: s.work.id, where: { columnId: s.status.id, values: ["not-a-label"] } }, target: 3 },
    { measure: { kind: "count", boardId: s.work.id, where: { columnId: s.status.id, checked: true } }, target: 3 },
    { measure: { kind: "sum", boardId: s.work.id, columnId: s.status.id }, target: 3 },
    { measure: { kind: "count", boardId: s.goals.id, groupId: s.tasks.id }, target: 3 },
  ];
  for (const value of bad) await expect(s.goal("x", value)).rejects.toMatchObject({ code: "invalid" });
  await expect(s.goal("x", { measure: { kind: "count", boardId: s.work.id, where: { columnId: text.id, values: ["x"] } }, target: 3 }))
    .rejects.toMatchObject({ details: { fields: { [`${s.goalCol.id}.measure.where.columnId`]: expect.any(String) } } });
  await expect(s.goal("x", { measure: { kind: "board_done", boardId: crypto.randomUUID() } })).rejects.toMatchObject({ code: "not_found" });
  await expect(s.goal("x", { measure: { kind: "item", itemId: crypto.randomUUID() } })).rejects.toMatchObject({ code: "not_found" });
});

test("another team's board, group, item and column ids are not_found, and so is goals.progress on its board", async () => {
  const s = await setup();
  const b = await setup(await createTestAccount());
  const theirItem = await b.task("Secret");
  const amount = await b.a.call("columns.create", { boardId: b.work.id, type: "numbers", title: "Amount" });
  const foreign = [
    { measure: { kind: "board_done", boardId: b.work.id } },
    { measure: { kind: "board_done", boardId: s.work.id, groupId: b.tasks.id } },
    { measure: { kind: "item", itemId: theirItem.id } },
    { measure: { kind: "sum", boardId: s.work.id, columnId: amount.id }, target: 5 },
    { measure: { kind: "count", boardId: s.work.id, where: { columnId: b.status.id, values: [b.label("Done")] } }, target: 5 },
  ];
  for (const value of foreign) await expect(s.goal("x", value)).rejects.toMatchObject({ code: "not_found" });
  await expect(s.a.call("goals.progress", { boardId: b.goals.id })).rejects.toMatchObject({ code: "not_found" });
  // A goal on My Work's quick add is checked the same way.
  await expect(s.a.call("myWork.quickAdd", { text: "x", boardId: s.goals.id, values: { [s.goalCol.id]: foreign[0] } }))
    .rejects.toMatchObject({ code: "not_found" });
});

test("a Goal column goes on items or subitems; a subitem's goal (a target) can't be measured by subitems or targets", async () => {
  const s = await setup();
  const sub = await s.a.call("columns.create", { boardId: s.work.id, scope: "subitem", type: "goal", title: "Progress" });
  expect(sub).toMatchObject({ type: "goal", scope: "subitem" });
  const col = await s.a.call("columns.create", { boardId: s.work.id, type: "goal", title: "Progress" });
  expect(col.type).toBe("goal");
  const g = await s.goal("Launch", { measure: { kind: "targets" } });
  expect((await s.one(g.id)).kind).toBe("targets");
  await expect(s.goal("x", { measure: { kind: "targets" }, target: 3 })).rejects.toMatchObject({ code: "invalid" });
  for (const kind of ["subitems", "targets"]) {
    await expect(s.target(g.id, "t", { measure: { kind } })).rejects.toMatchObject({
      code: "invalid", details: { fields: { [`${s.targetCol.id}.measure.kind`]: "A target is measured by a board, an item or a number sent in" } },
    });
  }
  const ok = await s.target(g.id, "t", { measure: { kind: "manual", current: 1 }, target: 2 });
  expect(ok.values[s.targetCol.id]).toMatchObject({ measure: { kind: "manual" } });
});

test("targets: the mean of each target's capped ratio, an unconnected or yes-or-no target counting 0 or 1", async () => {
  const s = await setup();
  const launch = await s.task("Launch", { [s.status.id]: s.label("Stuck") });
  const g = await s.goal("Q1", { measure: { kind: "targets" } });
  await s.target(g.id, "Over", { measure: { kind: "manual", current: 15 }, target: 10 });
  await s.target(g.id, "Half", { measure: { kind: "manual", current: 5 }, target: 10 });
  await s.target(g.id, "Not connected");
  await s.target(g.id, "Launched", { measure: { kind: "item", itemId: launch.id } });
  expect(await s.one(g.id)).toMatchObject({
    kind: "targets", current: 1, target: 4, start: 0, ratio: 0.375, done: false, unit: null, unitPosition: "right", problem: null,
    source: { boardId: null, boardName: null },
  });
  await s.a.call("items.update", { itemId: launch.id, values: { [s.status.id]: s.label("Done") } });
  expect(await s.one(g.id)).toMatchObject({ current: 2, target: 4, ratio: 0.625, done: false });

  const all = await s.goal("All", { measure: { kind: "targets" } });
  await s.target(all.id, "Count", { measure: { kind: "count", boardId: s.work.id }, target: 1 });
  await s.target(all.id, "Launched", { measure: { kind: "item", itemId: launch.id } });
  expect(await s.one(all.id)).toMatchObject({ current: 2, target: 2, ratio: 1, done: true, status: "achieved" });

  const none = await s.goal("None", { measure: { kind: "targets" } });
  expect(await s.one(none.id)).toMatchObject({ current: 0, target: 0, ratio: null, done: false, status: null });
});

test("goals.progress lists each goal's targets after it, with parentId, name and the parent's due date", async () => {
  const s = await setup();
  const g = await s.goal("Grow", { measure: { kind: "targets" } }, { [s.dueCol.id]: { date: "2030-01-10" } });
  const next = await s.goal("Next", { measure: { kind: "manual", current: 1 }, target: 2 });
  const first = await s.target(g.id, "First", { measure: { kind: "manual", current: 3 }, target: 4 }, { [s.subDueCol.id]: { date: "2029-05-01" } });
  const second = await s.target(g.id, "Second", { measure: { kind: "board_done", boardId: s.work.id } });
  await s.target(g.id, "Unconnected");
  const plain = await s.a.call("items.create", { boardId: s.goals.id, name: "Plain" });
  const orphan = await s.target(plain.id, "Orphan", { measure: { kind: "manual", current: 1 }, target: 2 });
  await s.task("A", { [s.status.id]: s.label("Done") });
  await s.task("B");
  const goals = await s.progress();
  expect(goals.map((e) => [e.name, e.parentId])).toEqual([["Grow", null], ["First", g.id], ["Second", g.id], ["Next", null], ["Orphan", plain.id]]);
  expect(goals.find((e) => e.itemId === first.id)).toMatchObject({ kind: "manual", columnId: s.targetCol.id, current: 3, target: 4, ratio: 0.75, due: "2029-05-01" });
  expect(goals.find((e) => e.itemId === second.id)).toMatchObject({ kind: "board_done", current: 1, target: 2, ratio: 0.5, due: "2030-01-10", source: { boardName: "Launch" } });
  expect(goals.find((e) => e.itemId === orphan.id)).toMatchObject({ due: null, ratio: 0.5 });
  expect(goals.find((e) => e.itemId === next.id)).toMatchObject({ parentId: null, name: "Next" });
  // The goal reads its three targets: 0.75, 0.5 and 0 for the unconnected one.
  expect(goals.find((e) => e.itemId === g.id)).toMatchObject({ current: 0, target: 3, ratio: 1.25 / 3 });
});

test("goals.preview reads a value before it is saved: a board, an item, a manual number", async () => {
  const s = await setup();
  await s.task("A", { [s.status.id]: s.label("Done") });
  const b = await s.task("B");
  expect(await s.a.call("goals.preview", { value: { measure: { kind: "board_done", boardId: s.work.id } } })).toEqual({
    current: 1, target: 2, start: 0, ratio: 0.5, done: false, unit: null, unitPosition: "right", problem: null,
    source: { boardId: s.work.id, boardName: "Launch", groupName: null, columnTitle: null, itemName: null, whereText: null },
  });
  expect(await s.a.call("goals.preview", { value: { measure: { kind: "item", itemId: b.id } } }))
    .toMatchObject({ current: 0, target: 1, done: false, source: { itemName: "B" } });
  expect(await s.a.call("goals.preview", { value: { measure: { kind: "manual", current: 5 }, target: 10, unit: "$", unitPosition: "left" } }))
    .toMatchObject({ current: 5, target: 10, ratio: 0.5, unit: "$", unitPosition: "left", source: { boardId: null } });
  expect((await s.a.call("activity.list", {})).entries.filter((e) => e.action.startsWith("goals"))).toEqual([]);
});

test("goals.preview refuses subitems and targets, a wrong fit with value fields, and another team's ids", async () => {
  const s = await setup();
  for (const kind of ["subitems", "targets"]) {
    await expect(s.a.call("goals.preview", { value: { measure: { kind } } } as never))
      .rejects.toMatchObject({ code: "invalid", message: expect.stringContaining("There is nothing to read before this goal is saved") });
  }
  const text = await s.a.call("columns.create", { boardId: s.work.id, type: "text", title: "Notes" });
  await expect(s.a.call("goals.preview", { value: { measure: { kind: "count", boardId: s.work.id, where: { columnId: text.id, values: ["x"] } }, target: 3 } }))
    .rejects.toMatchObject({ code: "invalid", details: { fields: { "value.measure.where.columnId": expect.any(String) } } });
  await expect(s.a.call("goals.preview", { value: { measure: { kind: "count", boardId: s.work.id } } } as never)).rejects.toMatchObject({ code: "invalid" });
  const b = await setup(await createTestAccount());
  await expect(s.a.call("goals.preview", { value: { measure: { kind: "board_done", boardId: b.work.id } } })).rejects.toMatchObject({ code: "not_found" });
  const theirs = await b.task("Secret");
  await expect(s.a.call("goals.preview", { value: { measure: { kind: "item", itemId: theirs.id } } })).rejects.toMatchObject({ code: "not_found" });
});

test("an unchanged goal value passes without checks", async () => {
  const s = await setup();
  const other = await s.a.call("boards.create", { workspaceId: s.ws.id, name: "Old" });
  const value = { measure: { kind: "board_done", boardId: other.id } };
  const g = await s.goal("b", value);
  await s.a.call("boards.delete", { boardId: other.id });
  const again = await s.a.call("items.update", { itemId: g.id, values: { [s.goalCol.id]: value } });
  expect(again.values[s.goalCol.id]).toEqual(value);
  await expect(s.a.call("items.update", { itemId: g.id, values: { [s.goalCol.id]: { ...value, measure: { ...value.measure, groupId: crypto.randomUUID() } } } }))
    .rejects.toMatchObject({ code: "not_found" });
});

test("rules can check a Goal cell for empty, but never set or match it", async () => {
  const s = await setup();
  const rule = await s.a.call("automations.create", {
    boardId: s.goals.id, name: "Goal set", trigger: { type: "item_created" },
    conditions: [{ columnId: s.goalCol.id, op: "is_not_empty" }], actions: [{ type: "post_comment", body: "New goal" }],
  });
  expect(rule.id).toBeTypeOf("string");
  const value = { measure: { kind: "manual", current: 1 }, target: 5 };
  await expect(s.a.call("automations.create", {
    boardId: s.goals.id, name: "Set goal", trigger: { type: "item_created" }, actions: [{ type: "set_column", columnId: s.goalCol.id, value }],
  })).rejects.toMatchObject({ code: "invalid" });
  await expect(s.a.call("automations.create", {
    boardId: s.goals.id, name: "Match goal", trigger: { type: "item_created" },
    conditions: [{ columnId: s.goalCol.id, op: "is", value }], actions: [{ type: "post_comment", body: "x" }],
  })).rejects.toMatchObject({ code: "invalid" });
});

test("goals.forBoard lists the goals on other boards that count a board, a target as its goal, and not the board's own", async () => {
  const s = await setup();
  const launch = await s.task("Launch", { [s.status.id]: s.label("Done") });
  await s.task("Other");
  const ship = await s.goal("Ship", { measure: { kind: "board_done", boardId: s.work.id } });
  await s.goal("By hand", { measure: { kind: "manual", current: 1 }, target: 2 });
  const q1 = await s.goal("Q1", { measure: { kind: "targets" } });
  await s.target(q1.id, "Two tasks", { measure: { kind: "count", boardId: s.work.id }, target: 4 });
  await s.target(q1.id, "Launched", { measure: { kind: "item", itemId: launch.id } });
  const one = await s.goal("One task", { measure: { kind: "item", itemId: launch.id } });
  const gone = await s.goal("Gone", { measure: { kind: "board_done", boardId: s.work.id } });
  await s.a.call("items.delete", { itemId: gone.id });
  // The work board's own Goal cell counts itself: not listed.
  const own = await s.a.call("columns.create", { boardId: s.work.id, type: "goal", title: "Progress" });
  await s.task("Self", { [own.id]: { measure: { kind: "board_done", boardId: s.work.id } } });

  const { goals } = await s.a.call("goals.forBoard", { boardId: s.work.id });
  expect(goals.map((g) => [g.name, g.itemId, g.boardId, g.boardName])).toEqual([
    ["Ship", ship.id, s.goals.id, "Goals"], ["Q1", q1.id, s.goals.id, "Goals"], ["One task", one.id, s.goals.id, "Goals"],
  ]);
  expect(goals[0]).toMatchObject({ ratio: 1 / 3, done: false, problem: null });
  expect(goals[1]).toMatchObject({ ratio: 0.875, done: false });
  expect(goals[2]).toMatchObject({ ratio: 1, done: true, status: "achieved" });
  // Nothing counts the goals board, and a deleted goals board's goals are gone.
  expect((await s.a.call("goals.forBoard", { boardId: s.goals.id })).goals).toEqual([]);
  await s.a.call("boards.delete", { boardId: s.goals.id });
  expect((await s.a.call("goals.forBoard", { boardId: s.work.id })).goals).toEqual([]);
});

test("goals.forBoard on another team's board is not_found, and never lists another team's goals", async () => {
  const s = await setup();
  const b = await setup(await createTestAccount());
  await b.goal("Theirs", { measure: { kind: "board_done", boardId: b.work.id } });
  await expect(s.a.call("goals.forBoard", { boardId: b.work.id })).rejects.toMatchObject({ code: "not_found" });
  expect((await s.a.call("goals.forBoard", { boardId: s.work.id })).goals).toEqual([]);
});
