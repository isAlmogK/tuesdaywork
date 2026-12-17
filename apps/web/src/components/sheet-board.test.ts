import { expect, test } from "vitest";
import { sheetBoard } from "./sheet-board";

const boards: Record<string, string> = { a: "b1", c: "b2" };
const boardIdFor = (id: string) => boards[id];

test("nothing to load while the sheet is closed", () => {
  expect(sheetBoard(null, boardIdFor, undefined)).toEqual({ kind: "closed" });
  expect(sheetBoard(null, boardIdFor, "b1")).toEqual({ kind: "closed" });
});

test("loads the board of a My Work item", () => {
  expect(sheetBoard("a", boardIdFor, undefined)).toEqual({ kind: "load", boardId: "b1" });
});

test("keeps the loaded board when the item is on it", () => {
  expect(sheetBoard("a", boardIdFor, "b1")).toEqual({ kind: "ready" });
});

test("keeps the loaded board for items not in My Work (a parent or a new subitem)", () => {
  expect(sheetBoard("parent", boardIdFor, "b1")).toEqual({ kind: "ready" });
});

test("switches boards when the item is on another board", () => {
  expect(sheetBoard("c", boardIdFor, "b1")).toEqual({ kind: "load", boardId: "b2" });
});

test("an unknown item with no board loaded is missing", () => {
  expect(sheetBoard("zzz", boardIdFor, undefined)).toEqual({ kind: "missing" });
});
