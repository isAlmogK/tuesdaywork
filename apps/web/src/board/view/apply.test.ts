import { expect, test } from "vitest";
import type { Item } from "@/lib/types";
import { makeColumn, makeGroup, makeItem } from "@/test/fixtures";
import { applyView, subitemsByParent, type ViewInput, type ViewResult } from "./apply";
import { EMPTY_VIEW, type GroupBy, type ViewState } from "./types";

const labels = [{ id: "w", name: "Working on it", color: "orange" }, { id: "d", name: "Done", color: "green" }];
const status = makeColumn({ id: "st", type: "status", title: "Status", settings: { labels } });
const owner = makeColumn({ id: "own", type: "people", title: "Owner" });
const g1 = makeGroup({ id: "g1", position: 1 });
const g2 = makeGroup({ id: "g2", position: 2 });
const items = [
  makeItem({ id: "a", groupId: "g1", position: 1, name: "Write brief", values: { st: "w", own: ["u1"] } }),
  makeItem({ id: "b", groupId: "g1", position: 2, name: "Ship launch", values: { st: "d" } }),
  makeItem({ id: "c", groupId: "g2", position: 1, name: "Plan party", values: { own: ["u2"] } }),
  makeItem({ id: "s", groupId: "g2", parentId: "c", position: 1, name: "Book the venue" }),
];
const base: Omit<ViewInput, "view" | "groupBy"> = {
  board: { id: "b1", groups: [g2, g1] },
  items,
  itemColumns: [status, owner],
  members: [],
  me: "u1",
  today: new Date(2026, 10, 14),
  sortKey: (columnId: string, item: Item) => (columnId === "st" ? ((item.values.st as string | undefined) ?? null) : null),
};
const run = (view: Partial<ViewState>, groupBy: GroupBy = { kind: "groups" }) => applyView({ ...base, view: { ...EMPTY_VIEW, ...view }, groupBy });
const ids = (result: ViewResult) => result.sections.map((s) => s.items.map((i) => i.id));

test("the default view is the board's groups in board order, top-level items only", () => {
  expect(ids(run({}))).toEqual([["a", "b"], ["c"]]);
});

test("search keeps the parents of matching subitems", () => {
  expect(ids(run({ search: "venue" }))).toEqual([[], ["c"]]);
  expect(ids(run({ search: "BRIEF" }))).toEqual([["a"], []]);
});

test("person, filters and search combine with AND", () => {
  expect(ids(run({ people: ["me"] }))).toEqual([["a"], []]);
  expect(ids(run({ filters: [{ columnId: "st", op: "is", value: ["d"] }] }))).toEqual([["b"], []]);
  expect(ids(run({ people: ["me"], filters: [{ columnId: "st", op: "is", value: ["d"] }] }))).toEqual([[], []]);
});

test("sorts reorder items inside each section", () => {
  expect(ids(run({ sorts: [{ columnId: "name", dir: "asc" }] }))).toEqual([["b", "a"], ["c"]]);
  expect(ids(run({ sorts: [{ columnId: "st", dir: "asc" }] }))).toEqual([["b", "a"], ["c"]]);
});

test("the flat list keeps the sort across groups, for views without sections (the Calendar)", () => {
  expect(run({}).items.map((i) => i.id)).toEqual(["a", "b", "c"]);
  expect(run({ sorts: [{ columnId: "name", dir: "asc" }] }).items.map((i) => i.id)).toEqual(["c", "b", "a"]);
  expect(run({ people: ["me"] }).items.map((i) => i.id)).toEqual(["a"]);
});

test("group by a status column, with subitems still by parent", () => {
  const result = run({}, { kind: "column", columnId: "st" });
  expect(result.sections.map((s) => [s.group.name, s.items.map((i) => i.id)])).toEqual([["Working on it", ["a"]], ["Done", ["b"]], ["No status", ["c"]]]);
  expect(result.subitems.get("c")?.map((i) => i.id)).toEqual(["s"]);
});

test("subitemsByParent keeps position order", () => {
  const subs = [makeItem({ id: "y", parentId: "p", position: 2 }), makeItem({ id: "x", parentId: "p", position: 1 })];
  expect(subitemsByParent(subs).get("p")?.map((i) => i.id)).toEqual(["x", "y"]);
});

test("a filtered, sorted 5,000-item board takes well under 100 ms", () => {
  const many = Array.from({ length: 5000 }, (_, i) => makeItem({ id: `x${i}`, groupId: i % 2 ? "g1" : "g2", position: i, name: `Task ${i}`, values: { st: i % 3 ? "w" : "d" } }));
  const start = performance.now();
  const result = applyView({
    ...base, items: many, groupBy: { kind: "groups" },
    view: { ...EMPTY_VIEW, search: "task", filters: [{ columnId: "st", op: "is", value: ["w"] }], sorts: [{ columnId: "name", dir: "desc" }] },
  });
  expect(result.sections.reduce((n, s) => n + s.items.length, 0)).toBe(3333);
  expect(performance.now() - start).toBeLessThan(100);
});
