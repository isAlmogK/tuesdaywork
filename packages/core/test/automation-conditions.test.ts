import { expect, test } from "vitest";
import { conditionMet, conditionsMet } from "../src/automations/conditions.ts";

const cols = [
  { id: "status", type: "status" }, { id: "owner", type: "people" }, { id: "tags", type: "tags" },
  { id: "notes", type: "text" }, { id: "due", type: "date" }, { id: "box", type: "checkbox" }, { id: "n", type: "numbers" },
];
const col = (id: string) => cols.find((c) => c.id === id);
const today = "2026-11-16";
const values = { status: "l-done", owner: ["u2", "u1"], tags: ["urgent"], notes: "Call the Printer", due: { date: "2026-11-10" }, box: false, n: 3 };
const met = (columnId: string, op: Parameters<typeof conditionMet>[0]["op"], value?: unknown) =>
  conditionMet({ columnId, op, value }, values, col(columnId), today);

test("is and is_not compare in the column's format; arrays ignore order", () => {
  expect(met("status", "is", "l-done")).toBe(true);
  expect(met("status", "is_not", "l-done")).toBe(false);
  expect(met("owner", "is", ["u1", "u2"])).toBe(true);
  expect(met("n", "is", 3)).toBe(true);
  expect(met("box", "is", false)).toBe(true);
  expect(met("due", "is", "2026-11-10")).toBe(true);
  expect(met("due", "is", { date: "2026-11-10" })).toBe(true);
});

test("empty means no value, an empty list, empty text or an unchecked box", () => {
  expect(met("box", "is_empty")).toBe(true);
  expect(met("notes", "is_empty")).toBe(false);
  expect(met("missing", "is_empty")).toBe(true);
  expect(met("owner", "is_not_empty")).toBe(true);
  expect(conditionMet({ columnId: "tags", op: "is_empty" }, { tags: [] }, col("tags"), today)).toBe(true);
});

test("contains: case-insensitive text, or one person or tag", () => {
  expect(met("notes", "contains", "printer")).toBe(true);
  expect(met("owner", "contains", "u1")).toBe(true);
  expect(met("owner", "contains", "u3")).toBe(false);
  expect(met("tags", "contains", "urgent")).toBe(true);
});

test("before and after compare dates, with today as a value", () => {
  expect(met("due", "before", "today")).toBe(true);
  expect(met("due", "after", "today")).toBe(false);
  expect(met("due", "after", "2026-11-01")).toBe(true);
  expect(conditionMet({ columnId: "due", op: "before", value: "today" }, {}, col("due"), today)).toBe(false);
});

test("conditions join with AND", () => {
  expect(conditionsMet([], values, cols, today)).toBe(true);
  expect(conditionsMet([{ columnId: "status", op: "is", value: "l-done" }, { columnId: "n", op: "is", value: 3 }], values, cols, today)).toBe(true);
  expect(conditionsMet([{ columnId: "status", op: "is", value: "l-done" }, { columnId: "n", op: "is", value: 4 }], values, cols, today)).toBe(false);
});

test("ignores lookup conditions when judging an item's columns", () => {
  expect(conditionsMet([{ field: "lookup.interest", op: "is", value: "interested" }], {}, [], "2026-12-15")).toBe(true);
});
