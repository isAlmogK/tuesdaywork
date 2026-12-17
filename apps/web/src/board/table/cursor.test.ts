import { expect, test } from "vitest";
import { cellDomId, isRowSelected } from "./cursor";

test("the row with the active cell is selected, whichever column is active", () => {
  expect(isRowSelected({ cursor: { rowKey: "i:a", col: 3 } }, "i:a")).toBe(true);
  expect(isRowSelected({ cursor: { rowKey: "i:a", col: 0 } }, "i:b")).toBe(false);
  expect(isRowSelected({ cursor: null }, "i:a")).toBe(false);
});

test("cell ids are unique per grid, row and column, and safe as DOM ids", () => {
  expect(cellDomId("g1", "i:a", 2)).toBe("g1-i_a-2");
  expect(cellDomId("«r0»", "i:a", 0)).not.toBe(cellDomId("«r0»", "i:a", 1));
  expect(cellDomId("«r0»", "i:a", 0)).toMatch(/^[\w-]+$/);
});
