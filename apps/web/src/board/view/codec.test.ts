import { expect, test } from "vitest";
import { ariaSort, hasViewParams, isDefaultView, readView, storedViewSearch, viewParams } from "./codec";
import { EMPTY_VIEW, type GroupBy, type ViewState } from "./types";

const full: ViewState = {
  search: "launch",
  people: ["me", "u2"],
  filters: [{ columnId: "st", op: "is", value: ["l1", "l2"] }, { columnId: "due", op: "overdue" }, { columnId: "n", op: "gt", value: 3 }],
  sorts: [{ columnId: "st", dir: "desc" }, { columnId: "name", dir: "asc" }],
  groupBy: { kind: "date", columnId: "due", bucket: "week" },
  hidden: ["c1", "c2"],
};

function roundTrip(view: ViewState): ViewState {
  const params = new URLSearchParams();
  for (const [key, value] of Object.entries(viewParams(view))) if (value !== null) params.set(key, value);
  return readView(new URLSearchParams(params.toString()));
}

test("an empty URL is the default view, and the default view writes no parameters", () => {
  expect(readView(new URLSearchParams(""))).toEqual(EMPTY_VIEW);
  expect(Object.values(viewParams(EMPTY_VIEW)).every((v) => v === null)).toBe(true);
  expect(isDefaultView(EMPTY_VIEW)).toBe(true);
  expect(isDefaultView(full)).toBe(false);
});

test("every part of the view survives the URL", () => {
  expect(roundTrip(full)).toEqual(full);
});

test("group-by forms", () => {
  const forms: GroupBy[] = [{ kind: "groups" }, { kind: "column", columnId: "c1" }, { kind: "date", columnId: "c2", bucket: "month" }];
  for (const groupBy of forms) expect(roundTrip({ ...EMPTY_VIEW, groupBy }).groupBy).toEqual(groupBy);
  expect(readView(new URLSearchParams("g=sideways")).groupBy).toBeNull();
});

test("malformed parts are ignored, not fatal", () => {
  const view = readView(new URLSearchParams("f=not-json&sort=c1.sideways,name.asc&who=,,u1"));
  expect(view.filters).toEqual([]);
  expect(view.sorts).toEqual([{ columnId: "name", dir: "asc" }]);
  expect(view.people).toEqual(["u1"]);
  const f = JSON.stringify([["c1", "explode"], ["c2", "empty"], [3, "is"], ["c3", "is", { x: 1 }]]);
  expect(readView(new URLSearchParams({ f })).filters).toEqual([{ columnId: "c2", op: "empty" }]);
});

test("hasViewParams ignores view and item; the stored view leaves out the search", () => {
  expect(hasViewParams(new URLSearchParams("view=kanban&item=i1"))).toBe(false);
  expect(hasViewParams(new URLSearchParams("view=kanban&hide=c1"))).toBe(true);
  const stored = new URLSearchParams(storedViewSearch(full));
  expect(stored.get("q")).toBeNull();
  expect(readView(stored)).toEqual({ ...full, search: "" });
  expect(storedViewSearch(EMPTY_VIEW)).toBe("");
});

test("ariaSort reports a column's sort direction", () => {
  expect(ariaSort(full.sorts, "st")).toBe("descending");
  expect(ariaSort(full.sorts, "name")).toBe("ascending");
  expect(ariaSort(full.sorts, "zz")).toBe("none");
});
