import { expect, test } from "vitest";
import { COLUMN_META, COLUMN_TYPE_ORDER, columnWidth, isKnownColumnType, isReadOnlyColumn } from "./meta";

test("there are 25 column types, each with a label and a usable width", () => {
  expect(COLUMN_TYPE_ORDER).toHaveLength(25);
  for (const type of COLUMN_TYPE_ORDER) {
    expect(COLUMN_META[type].label).not.toBe("");
    expect(COLUMN_META[type].width).toBeGreaterThanOrEqual(90);
  }
});

test("only computed types are read-only", () => {
  expect(COLUMN_TYPE_ORDER.filter((t) => COLUMN_META[t].readOnly)).toEqual(["progress", "rollup", "formula", "item_id", "created", "last_updated"]);
});

test("unknown types get a default width", () => {
  expect(isKnownColumnType("status")).toBe(true);
  expect(isKnownColumnType("mirror")).toBe(false);
  expect(columnWidth("mirror")).toBe(140);
});

test("computed types and imported read-only columns can't be edited", () => {
  expect(isReadOnlyColumn({ type: "progress", settings: {} })).toBe(true);
  expect(isReadOnlyColumn({ type: "text", settings: { readOnly: true, importedType: "formula" } })).toBe(true);
  expect(isReadOnlyColumn({ type: "text", settings: {} })).toBe(false);
  expect(isReadOnlyColumn({ type: "files", settings: {} })).toBe(false);
});
