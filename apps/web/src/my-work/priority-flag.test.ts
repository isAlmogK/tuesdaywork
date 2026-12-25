import { expect, test } from "vitest";
import type { Column } from "@/lib/types";
import { priorityFlag } from "./priority-flag";

const labels = [
  { id: "c", name: "Critical", color: "red" }, { id: "h", name: "High", color: "orange" },
  { id: "m", name: "Medium", color: "blue" }, { id: "l", name: "Low", color: "gray" }, { id: "w", name: "critical ⚠️", color: "pink" },
];
const column = (settings: Record<string, unknown> = { labels }): Column => ({
  id: "p", boardId: "b", scope: "item", type: "priority", title: "Priority", settings, position: 0,
}) as Column;

test("a phone row flags the priorities that need attention, in the label's own name and colour", () => {
  expect(priorityFlag(column(), "c")).toEqual({ name: "Critical", color: "red" });
  expect(priorityFlag(column(), "h")).toEqual({ name: "High", color: "orange" });
  expect(priorityFlag(column(), "w")).toEqual({ name: "critical ⚠️", color: "pink" });
});

test("other priorities, no value, a deleted label and no column give no flag", () => {
  expect(priorityFlag(column(), "m")).toBeNull();
  expect(priorityFlag(column(), "l")).toBeNull();
  expect(priorityFlag(column(), null)).toBeNull();
  expect(priorityFlag(column(), "gone")).toBeNull();
  expect(priorityFlag(column({}), "h")).toBeNull();
  expect(priorityFlag(undefined, "h")).toBeNull();
});
