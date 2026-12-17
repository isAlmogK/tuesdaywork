import { expect, test } from "vitest";
import { createTestAccount } from "./helpers.ts";

type Labels = { labels: { id: string; name: string }[] };

async function setup() {
  const a = await createTestAccount();
  const ws = await a.call("workspaces.create", { name: "Ops" });
  const board = await a.call("boards.create", { workspaceId: ws.id, name: "Launch" });
  // A monday-style Priority: a Status column with priority labels, a done label, an on-hold label and a width.
  const col = await a.call("columns.create", {
    boardId: board.id, type: "status", title: "Priority",
    settings: { labels: [{ id: "11111111-1111-4111-8111-111111111111", name: "High", color: "red" }, { id: "22222222-2222-4222-8222-222222222222", name: "Low", color: "gray" }] },
  });
  const [high, low] = (col.settings as Labels).labels;
  await a.call("columns.update", { columnId: col.id, settings: { doneLabelIds: [low!.id], holdLabelIds: [high!.id], width: 220 } });
  const item = await a.call("items.create", { boardId: board.id, groupId: board.groups[0]!.id, name: "Ship it", values: { [col.id]: high!.id } });
  return { a, board, col, high: high!, item };
}

test("a Status column converts to Priority, keeping labels, width and values and dropping done and on hold", async () => {
  const { a, col, high, item } = await setup();
  const converted = await a.call("columns.convertToPriority", { columnId: col.id });
  expect(converted.type).toBe("priority");
  expect(converted.title).toBe("Priority");
  expect((converted.settings as Labels).labels.map((l) => l.name)).toEqual(["High", "Low"]);
  expect(converted.settings).toMatchObject({ width: 220 });
  expect(converted.settings).not.toHaveProperty("doneLabelIds");
  expect(converted.settings).not.toHaveProperty("doneLabelId");
  expect(converted.settings).not.toHaveProperty("holdLabelIds");
  const after = await a.call("items.get", { itemId: item.id });
  expect(after.values[col.id]).toBe(high.id);
  // The value still validates against the converted column.
  await a.call("items.update", { itemId: item.id, values: { [col.id]: high.id } });
});

test("only a Status column converts to Priority", async () => {
  const { a, board } = await setup();
  const text = await a.call("columns.create", { boardId: board.id, type: "text", title: "Notes" });
  await expect(a.call("columns.convertToPriority", { columnId: text.id })).rejects.toMatchObject({ code: "invalid" });
});

test("cross-account: another account cannot convert a column", async () => {
  const { col } = await setup();
  const b = await createTestAccount();
  await expect(b.call("columns.convertToPriority", { columnId: col.id })).rejects.toMatchObject({ code: "not_found" });
});
