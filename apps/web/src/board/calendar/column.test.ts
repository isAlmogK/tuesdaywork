import { expect, test } from "vitest";
import type { Column } from "@/lib/types";
import { calendarColumn, calendarColumns } from "./column";

const col = (id: string, type: string, position: number, scope = "item"): Column =>
  ({ id, type, position, scope, title: id, settings: {} }) as unknown as Column;

const columns = [col("tl", "timeline", 1), col("st", "status", 0), col("due", "date", 3), col("start", "date", 2), col("sub", "date", 0, "subitem")];

test("the picker lists the item Date and Timeline columns in board order", () => {
  expect(calendarColumns(columns).map((c) => c.id)).toEqual(["tl", "start", "due"]);
});

test("the default is the first Date column, else the first Timeline column", () => {
  expect(calendarColumn(columns, null)?.id).toBe("start");
  expect(calendarColumn([col("tl", "timeline", 1), col("st", "status", 0)], null)?.id).toBe("tl");
  expect(calendarColumn([col("st", "status", 0)], null)).toBeUndefined();
});

test("the chosen column wins while it is still a Date or Timeline column", () => {
  expect(calendarColumn(columns, "tl")?.id).toBe("tl");
  expect(calendarColumn(columns, "st")?.id).toBe("start");
  expect(calendarColumn(columns, "gone")?.id).toBe("start");
  expect(calendarColumn(columns, "sub")?.id).toBe("start");
});
