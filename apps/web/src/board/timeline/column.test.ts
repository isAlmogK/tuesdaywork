import { expect, test } from "vitest";
import type { Column } from "@/lib/types";
import { timelineColumn, timelineColumns } from "./column";

const col = (id: string, type: string, position: number, scope = "item"): Column =>
  ({ id, type, position, scope, title: id, settings: {} }) as unknown as Column;

const columns = [col("due", "date", 0), col("late", "timeline", 3), col("plan", "timeline", 1), col("sub", "timeline", 0, "subitem")];

test("the picker lists only the item Timeline columns, in board order", () => {
  expect(timelineColumns(columns).map((c) => c.id)).toEqual(["plan", "late"]);
});

test("the chosen Timeline column wins, else the first one; Date columns aren't offered", () => {
  expect(timelineColumn(columns, "late")?.id).toBe("late");
  expect(timelineColumn(columns, null)?.id).toBe("plan");
  expect(timelineColumn(columns, "due")?.id).toBe("plan");
  expect(timelineColumn(columns, "sub")?.id).toBe("plan");
  expect(timelineColumn([col("due", "date", 0)], null)).toBeUndefined();
});
