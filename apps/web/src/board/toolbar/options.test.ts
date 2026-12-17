import { expect, test } from "vitest";
import { makeColumn } from "@/test/fixtures";
import { groupByLabel, groupByOptions, nextSortRule, sortFields } from "./options";

const status = makeColumn({ id: "st", type: "status", title: "Status" });
const owner = makeColumn({ id: "own", type: "people", title: "Owner" });
const due = makeColumn({ id: "due", type: "date", title: "Due" });
const notes = makeColumn({ id: "t", type: "text", title: "Notes" });
const columns = [status, owner, due, notes];

test("group-by options: groups, each groupable column, each date column by week and month", () => {
  expect(groupByOptions(columns).map((o) => [o.key, o.label])).toEqual([
    ["groups", "Board groups"], ["col.st", "Status"], ["col.own", "Owner"], ["date.due.week", "Due by week"], ["date.due.month", "Due by month"],
  ]);
  expect(groupByLabel({ kind: "column", columnId: "own" }, columns)).toBe("Owner");
  expect(groupByLabel({ kind: "date", columnId: "due", bucket: "month" }, columns)).toBe("Due by month");
  expect(groupByLabel({ kind: "groups" }, columns)).toBe("Board groups");
});

test("sort fields start with the name, and a new sort takes the first unused field", () => {
  expect(sortFields([status]).map((f) => f.id)).toEqual(["name", "st"]);
  expect(nextSortRule([], [status])).toEqual({ columnId: "name", dir: "asc" });
  expect(nextSortRule([{ columnId: "name", dir: "desc" }], [status])).toEqual({ columnId: "st", dir: "asc" });
  expect(nextSortRule([{ columnId: "name", dir: "asc" }, { columnId: "st", dir: "asc" }], [status])).toBeNull();
});
