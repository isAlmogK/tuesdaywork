import { expect, test } from "vitest";
import { createTestAccount } from "./helpers.ts";

async function setup() {
  const a = await createTestAccount();
  const ws = await a.call("workspaces.create", { name: "Ops" });
  const board = await a.call("boards.create", { workspaceId: ws.id, name: "Launch" });
  const docCol = await a.call("columns.create", { boardId: board.id, type: "doc", title: "Docs" });
  const placeCol = await a.call("columns.create", { boardId: board.id, type: "location", title: "Venue" });
  const brief = await a.call("docs.create", { workspaceId: ws.id, title: "Brief" });
  const notes = await a.call("docs.create", { workspaceId: ws.id, title: "Notes" });
  return { a, ws, board, docCol, placeCol, brief, notes };
}

test("a Doc cell holds live docs of the team, without repeats", async () => {
  const { a, board, docCol, brief, notes } = await setup();
  const item = await a.call("items.create", { boardId: board.id, name: "Kickoff", values: { [docCol.id]: [brief.id, notes.id] } });
  expect(item.values[docCol.id]).toEqual([brief.id, notes.id]);
  await expect(a.call("items.update", { itemId: item.id, values: { [docCol.id]: [brief.id, brief.id] } }))
    .rejects.toMatchObject({ code: "invalid" });
  await expect(a.call("items.update", { itemId: item.id, values: { [docCol.id]: [crypto.randomUUID()] } }))
    .rejects.toMatchObject({ code: "not_found", message: "Doc not found" });
});

test("a deleted doc can't be added, but one already in the cell doesn't block other changes", async () => {
  const { a, ws, board, docCol, brief, notes } = await setup();
  const item = await a.call("items.create", { boardId: board.id, name: "Kickoff", values: { [docCol.id]: [brief.id] } });
  await a.call("docs.delete", { docId: brief.id });
  const extra = await a.call("docs.create", { workspaceId: ws.id, title: "Extra" });
  await a.call("docs.delete", { docId: extra.id });
  await expect(a.call("items.update", { itemId: item.id, values: { [docCol.id]: [brief.id, extra.id] } }))
    .rejects.toMatchObject({ code: "not_found" });
  const updated = await a.call("items.update", { itemId: item.id, values: { [docCol.id]: [brief.id, notes.id] } });
  expect(updated.values[docCol.id]).toEqual([brief.id, notes.id]);
});

test("another team's doc is not_found in a Doc cell", async () => {
  const { a, board, docCol } = await setup();
  const b = await createTestAccount();
  const bWs = await b.call("workspaces.create", { name: "Theirs" });
  const theirs = await b.call("docs.create", { workspaceId: bWs.id, title: "Secret" });
  await expect(a.call("items.create", { boardId: board.id, name: "x", values: { [docCol.id]: [theirs.id] } }))
    .rejects.toMatchObject({ code: "not_found" });
});

test("a Location cell takes an address, with coordinates together or not at all", async () => {
  const { a, board, placeCol } = await setup();
  const typed = await a.call("items.create", { boardId: board.id, name: "Dinner", values: { [placeCol.id]: { address: "Rua Augusta 1, Lisbon" } } });
  expect(typed.values[placeCol.id]).toEqual({ address: "Rua Augusta 1, Lisbon" });
  const found = await a.call("items.update", { itemId: typed.id, values: { [placeCol.id]: { address: "Lisbon", lat: 38.72, lng: -9.14 } } });
  expect(found.values[placeCol.id]).toEqual({ address: "Lisbon", lat: 38.72, lng: -9.14 });
  for (const bad of [{ address: "" }, { address: "x", lat: 10 }, { address: "x", lat: 91, lng: 0 }]) {
    await expect(a.call("items.update", { itemId: typed.id, values: { [placeCol.id]: bad } })).rejects.toMatchObject({ code: "invalid" });
  }
});

test("docs.list by boardId returns the docs in the board's Doc cells, subitems included", async () => {
  const { a, ws, board, docCol, brief, notes } = await setup();
  const subDocCol = await a.call("columns.create", { boardId: board.id, scope: "subitem", type: "doc", title: "Sub docs" });
  const unused = await a.call("docs.create", { workspaceId: ws.id, title: "Unused" });
  const item = await a.call("items.create", { boardId: board.id, name: "Kickoff", values: { [docCol.id]: [notes.id] } });
  await a.call("items.create", { boardId: board.id, parentId: item.id, name: "Sub", values: { [subDocCol.id]: [brief.id] } });
  expect((await a.call("docs.list", { boardId: board.id })).docs.map((d) => d.title)).toEqual(["Brief", "Notes"]);
  expect((await a.call("docs.list", { boardId: board.id })).docs.map((d) => d.id)).not.toContain(unused.id);
});

test("docs.list with only a query searches every workspace in the team, newest first, at most 20", async () => {
  const { a, brief } = await setup();
  const other = await a.call("workspaces.create", { name: "Other" });
  const older = await a.call("docs.create", { workspaceId: other.id, title: "Brief for sales" });
  await a.call("docs.update", { docId: brief.id, body: "newer" });
  expect((await a.call("docs.list", { query: "brief" })).docs.map((d) => d.id)).toEqual([brief.id, older.id]);
  for (let i = 0; i < 22; i++) await a.call("docs.create", { workspaceId: other.id, title: `Many ${i}` });
  expect((await a.call("docs.list", { query: "many" })).docs).toHaveLength(20);
  await expect(a.call("docs.list", {})).rejects.toMatchObject({ code: "invalid" });
  await expect(a.call("docs.list", { workspaceId: other.id, boardId: crypto.randomUUID() })).rejects.toMatchObject({ code: "invalid" });
});

test("docs.list by another team's board is not_found, and a query never finds their docs", async () => {
  const { a } = await setup();
  const b = await createTestAccount();
  const bWs = await b.call("workspaces.create", { name: "Theirs" });
  const bBoard = await b.call("boards.create", { workspaceId: bWs.id, name: "Theirs" });
  await b.call("docs.create", { workspaceId: bWs.id, title: "Brief of B" });
  await expect(a.call("docs.list", { boardId: bBoard.id })).rejects.toMatchObject({ code: "not_found" });
  expect((await a.call("docs.list", { query: "Brief of B" })).docs).toEqual([]);
});
