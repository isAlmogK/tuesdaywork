import { expect, test } from "vitest";
import { makeGroup, makeItem } from "@/test/fixtures";
import { buildRows, type Row } from "../rows";
import { subitemsByParent } from "../view/apply";
import { firstCursor, isNavKey, moveCursor } from "./grid-nav";

const g1 = makeGroup({ id: "g1" });
const a = makeItem({ id: "a", groupId: "g1", position: 1 });
const b = makeItem({ id: "b", groupId: "g1", position: 2 });
const s = makeItem({ id: "s", groupId: "g1", parentId: "a" });
const rows = buildRows({
  sections: [{ group: g1, items: [a, b], virtual: false, value: "g1" }],
  subitems: subitemsByParent([a, b, s]),
  collapsed: new Set(),
  expanded: new Set(["a"]),
});
// rows: g:g1, i:a, sh:a, i:s, as:a, i:b, ai:g1
const colCount = (row: Row) => (row.kind === "item" ? (row.depth === 0 ? 5 : 3) : 1);

test("the first cursor is the first item's name cell", () => {
  expect(firstCursor(rows)).toEqual({ rowKey: "i:a", col: 0 });
});

test("left and right stay inside the row", () => {
  expect(moveCursor(rows, { rowKey: "i:a", col: 0 }, "ArrowLeft", colCount)).toEqual({ rowKey: "i:a", col: 0 });
  expect(moveCursor(rows, { rowKey: "i:a", col: 4 }, "ArrowRight", colCount)).toEqual({ rowKey: "i:a", col: 4 });
  expect(moveCursor(rows, { rowKey: "i:a", col: 1 }, "ArrowRight", colCount)).toEqual({ rowKey: "i:a", col: 2 });
});

test("down skips headers and add rows and clamps the column to the target row", () => {
  expect(moveCursor(rows, { rowKey: "i:a", col: 4 }, "ArrowDown", colCount)).toEqual({ rowKey: "i:s", col: 2 });
  expect(moveCursor(rows, { rowKey: "i:s", col: 2 }, "ArrowDown", colCount)).toEqual({ rowKey: "i:b", col: 2 });
});

test("up from the first item stays put", () => {
  expect(moveCursor(rows, { rowKey: "i:a", col: 1 }, "ArrowUp", colCount)).toEqual({ rowKey: "i:a", col: 1 });
});

test("a cursor on a row that is gone restarts at the first item", () => {
  expect(moveCursor(rows, { rowKey: "i:gone", col: 3 }, "ArrowDown", colCount)).toEqual({ rowKey: "i:a", col: 0 });
});

test("only arrow keys navigate", () => {
  expect(isNavKey("ArrowUp")).toBe(true);
  expect(isNavKey("Enter")).toBe(false);
});
