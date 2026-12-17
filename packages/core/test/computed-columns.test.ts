import { eq } from "drizzle-orm";
import { expect, test } from "vitest";
import { validateValues } from "../src/columns/validate.ts";
import { items } from "../src/db/schema/work.ts";
import { createTestAccount, db } from "./helpers.ts";

async function setup() {
  const a = await createTestAccount();
  const ws = await a.call("workspaces.create", { name: "Ops" });
  const board = await a.call("boards.create", { workspaceId: ws.id, name: "Costs" });
  const cost = await a.call("columns.create", { boardId: board.id, type: "numbers", title: "Cost" });
  const hours = await a.call("columns.create", { boardId: board.id, scope: "subitem", type: "numbers", title: "Hours" });
  const span = await a.call("columns.create", { boardId: board.id, scope: "subitem", type: "timeline", title: "Timeline" });
  return { a, board, cost, hours, span };
}

test("rollup: a subitem source with a function that fits it", async () => {
  const { a, board, hours, span } = await setup();
  const total = await a.call("columns.create", { boardId: board.id, type: "rollup", title: "Total", settings: { sourceColumnId: hours.id, function: "sum" } });
  expect(total.settings).toMatchObject({ sourceColumnId: hours.id, function: "sum" });
  const unset = await a.call("columns.create", { boardId: board.id, type: "rollup", title: "Later" });
  expect(unset.settings).toMatchObject({ function: "sum" });
  await expect(a.call("columns.create", { boardId: board.id, type: "rollup", title: "Bad", settings: { sourceColumnId: hours.id, function: "span" } }))
    .rejects.toThrow(/span doesn't work on Hours/);
  await expect(a.call("columns.update", { columnId: total.id, settings: { sourceColumnId: span.id } }))
    .rejects.toThrow(/sum doesn't work on Timeline/);
  const moved = await a.call("columns.update", { columnId: total.id, settings: { sourceColumnId: span.id, function: "span" } });
  expect(moved.settings).toMatchObject({ sourceColumnId: span.id, function: "span" });
  await expect(a.call("columns.create", { boardId: board.id, scope: "subitem", type: "rollup", title: "Sub", settings: { sourceColumnId: hours.id, function: "sum" } }))
    .rejects.toThrow(/item column/);
});

test("rollup: an item column or another account's column is not a source", async () => {
  const { a, board, cost } = await setup();
  await expect(a.call("columns.create", { boardId: board.id, type: "rollup", title: "X", settings: { sourceColumnId: cost.id, function: "sum" } }))
    .rejects.toThrow(/subitem column of this board/);
  const other = await setup();
  await expect(a.call("columns.create", { boardId: board.id, type: "rollup", title: "X", settings: { sourceColumnId: other.hours.id, function: "sum" } }))
    .rejects.toThrow(/subitem column of this board/);
});

test("formula: titles are stored as ids, errors and cycles are refused", async () => {
  const { a, board, cost } = await setup();
  const yearly = await a.call("columns.create", { boardId: board.id, type: "formula", title: "Yearly", settings: { expression: "{cost} * 12", unit: "$", unitPosition: "left" } });
  expect(yearly.settings).toMatchObject({ expression: `{${cost.id}} * 12`, unit: "$", unitPosition: "left" });
  const empty = await a.call("columns.create", { boardId: board.id, type: "formula", title: "Empty" });
  expect(empty.settings).toMatchObject({ expression: "" });
  await expect(a.call("columns.create", { boardId: board.id, type: "formula", title: "Bad", settings: { expression: "{Cost} *" } }))
    .rejects.toThrow(/ends too early/);
  await expect(a.call("columns.create", { boardId: board.id, type: "formula", title: "Who", settings: { expression: "{Hours}" } }))
    .rejects.toThrow(/No column "Hours"/);
  const twice = await a.call("columns.create", { boardId: board.id, type: "formula", title: "Twice", settings: { expression: "{Yearly} * 2" } });
  await expect(a.call("columns.update", { columnId: yearly.id, settings: { expression: "{Twice} + 1" } })).rejects.toThrow(/circular/);
  // A rename keeps the formula working: it holds the id.
  await a.call("columns.update", { columnId: cost.id, title: "Monthly cost" });
  const renamed = await a.call("columns.update", { columnId: twice.id, settings: { expression: "{Monthly cost} + {Yearly}" } });
  expect(renamed.settings.expression).toBe(`{${cost.id}} + {${yearly.id}}`);
});

test("created and last updated: writes set the item's timestamps, not values", async () => {
  const { a, board } = await setup();
  const created = await a.call("columns.create", { boardId: board.id, type: "created", title: "Creation log" });
  const updated = await a.call("columns.create", { boardId: board.id, type: "last_updated", title: "Last updated" });
  const item = await a.call("items.create", { boardId: board.id, name: "Old task", values: { [created.id]: "2024-08-27 14:40:10 UTC" } });
  expect(item.createdAt).toBe("2024-08-27T14:40:10.000Z");
  expect(item.createdBy).toBe(a.userId);
  expect(item.values).toEqual({});

  const back = await a.call("items.update", { itemId: item.id, values: { [updated.id]: "2025-01-02T03:04:05Z" } });
  expect(back.updatedAt).toBe("2025-01-02T03:04:05.000Z");
  expect(back.createdAt).toBe("2024-08-27T14:40:10.000Z");
  expect(back.values).toEqual({});

  const fresh = await a.call("items.update", { itemId: item.id, name: "Renamed" });
  expect(Date.parse(fresh.updatedAt)).toBeGreaterThan(Date.parse("2026-01-01"));

  await expect(a.call("items.update", { itemId: item.id, values: { [created.id]: null } })).rejects.toThrow(/can't be cleared/);
  await expect(a.call("items.update", { itemId: item.id, values: { [created.id]: "last week" } })).rejects.toThrow(/Creation log/);
  const [row] = await db.select().from(items).where(eq(items.id, item.id));
  expect(row!.createdAt.toISOString()).toBe("2024-08-27T14:40:10.000Z");
});

test("formula and rollup cells can't be written", async () => {
  const { a, board } = await setup();
  const f = await a.call("columns.create", { boardId: board.id, type: "formula", title: "F", settings: { expression: "1" } });
  const item = await a.call("items.create", { boardId: board.id, name: "x" });
  await expect(a.call("items.update", { itemId: item.id, values: { [f.id]: 2 } })).rejects.toThrow(/computed/);
});

test("validateValues refuses timestamps unless the caller allows them", () => {
  const created = { id: "c1", type: "created", title: "Created", settings: {} };
  expect(() => validateValues([created], { c1: "2024-08-27" }, new Set())).toThrow(/items\.update/);
  expect(validateValues([created], { c1: "2024-08-27" }, new Set(), { allowTimestamps: true })).toEqual({ c1: "2024-08-27T00:00:00.000Z" });
});

test("a width change sent with the other settings doesn't re-check a rollup whose source was deleted", async () => {
  const { a, board, hours } = await setup();
  const total = await a.call("columns.create", { boardId: board.id, type: "rollup", title: "Total", settings: { sourceColumnId: hours.id, function: "sum" } });
  await a.call("columns.delete", { columnId: hours.id });
  const wider = await a.call("columns.update", { columnId: total.id, settings: { ...total.settings, width: 200 } });
  expect(wider.settings.width).toBe(200);
});
