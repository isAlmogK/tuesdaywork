import { expect, test } from "vitest";
import type { Item, Member } from "@/lib/types";
import { makeColumn, makeGroup, makeItem } from "@/test/fixtures";
import { buildSections, canMoveItems, defaultKanbanGroupBy, isAtTarget, moveOptions, moveTarget, orderedTopItems, resolveGroupBy, type Section } from "./group-by";
import type { GroupBy } from "./types";

const g1 = makeGroup({ id: "g1", name: "Now", position: 1 });
const g2 = makeGroup({ id: "g2", name: "Later", position: 2 });
const board = { id: "b1", groups: [g2, g1] };
const labels = [{ id: "w", name: "Working on it", color: "orange" }, { id: "d", name: "Done", color: "green" }];
const status = makeColumn({ id: "st", type: "status", title: "Status", settings: { labels } });
const owner = makeColumn({ id: "own", type: "people", title: "Owner" });
const channel = makeColumn({ id: "dd", type: "dropdown", title: "Channel", settings: { options: [{ id: "x", name: "Web", color: "teal" }, { id: "y", name: "Ads", color: "pink" }] } });
const due = makeColumn({ id: "due", type: "date", title: "Due" });
const notes = makeColumn({ id: "t", type: "text", title: "Notes" });
const columns = [status, owner, channel, due, notes];
const members: Member[] = [
  { userId: "u1", name: "Ana", email: "ana@test.local", role: "member" },
  { userId: "u2", name: "Ben", email: "ben@test.local", role: "member" },
];
const today = new Date(2026, 10, 14);
const sections = (groupBy: GroupBy, items: Item[]) => buildSections({ groupBy, items, board, columns, members, today });
const outline = (list: Section[]) => list.map((s) => [s.group.name, s.items.map((i) => i.id)]);

test("board groups in position order, empty ones kept", () => {
  const items = [makeItem({ id: "a", groupId: "g2" }), makeItem({ id: "b", groupId: "g2" })];
  const list = sections({ kind: "groups" }, items);
  expect(outline(list)).toEqual([["Now", []], ["Later", ["a", "b"]]]);
  expect(list[1]).toMatchObject({ virtual: false, value: "g2", group: g2 });
});

test("status: one section per label in label order, then No status for empty or unknown labels", () => {
  const items = [makeItem({ id: "a", values: { st: "d" } }), makeItem({ id: "b", values: {} }), makeItem({ id: "c", values: { st: "w" } }), makeItem({ id: "e", values: { st: "gone" } })];
  const list = sections({ kind: "column", columnId: "st" }, items);
  expect(outline(list)).toEqual([["Working on it", ["c"]], ["Done", ["a"]], ["No status", ["b", "e"]]]);
  expect(list[1]).toMatchObject({ virtual: true, value: "d", group: { id: "v:st:d", color: "green", boardId: "b1" } });
  expect(list[2]).toMatchObject({ value: null, group: { id: "v:st:none", color: "gray" } });
});

test("people: one section per combination, by name, then No owner", () => {
  const items = [makeItem({ id: "a", values: { own: ["u2", "u1"] } }), makeItem({ id: "b", values: { own: ["u1"] } }), makeItem({ id: "c", values: { own: ["u1", "u2"] } }), makeItem({ id: "d" })];
  const list = sections({ kind: "column", columnId: "own" }, items);
  expect(outline(list)).toEqual([["Ana", ["b"]], ["Ana, Ben", ["a", "c"]], ["No owner", ["d"]]]);
  expect(list[1]!.value).toEqual(["u1", "u2"]);
});

test("dropdown: combinations by name, colored like their first option", () => {
  const items = [makeItem({ id: "e", values: { dd: ["y"] } }), makeItem({ id: "f", values: { dd: ["y", "x"] } })];
  const list = sections({ kind: "column", columnId: "dd" }, items);
  expect(outline(list)).toEqual([["Ads", ["e"]], ["Web, Ads", ["f"]], ["No channel", []]]);
  expect(list[1]!.group.color).toBe("teal");
});

test("dates by week (Mondays) and by month, in date order, then No due", () => {
  const items = [
    makeItem({ id: "h", values: { due: { date: "2026-11-12" } } }),
    makeItem({ id: "i", values: { due: { date: "2026-11-03" } } }),
    makeItem({ id: "j", values: { due: { date: "2026-12-01" } } }),
    makeItem({ id: "k" }),
  ];
  expect(outline(sections({ kind: "date", columnId: "due", bucket: "week" }, items))).toEqual([
    ["Week of Nov 2", ["i"]], ["Week of Nov 9", ["h"]], ["Week of Nov 30", ["j"]], ["No due", ["k"]],
  ]);
  const months = sections({ kind: "date", columnId: "due", bucket: "month" }, items);
  expect(outline(months)).toEqual([["November 2026", ["h", "i"]], ["December 2026", ["j"]], ["No due", ["k"]]]);
  expect(months[0]!.value).toBe("2026-11");
});

test("a group-by that no longer fits the board falls back", () => {
  const fallback: GroupBy = { kind: "groups" };
  expect(resolveGroupBy(null, columns, fallback)).toBe(fallback);
  expect(resolveGroupBy({ kind: "column", columnId: "gone" }, columns, fallback)).toBe(fallback);
  expect(resolveGroupBy({ kind: "column", columnId: "t" }, columns, fallback)).toBe(fallback);
  expect(resolveGroupBy({ kind: "date", columnId: "st", bucket: "week" }, columns, fallback)).toBe(fallback);
  expect(resolveGroupBy({ kind: "column", columnId: "own" }, columns, fallback)).toEqual({ kind: "column", columnId: "own" });
  expect(resolveGroupBy({ kind: "date", columnId: "due", bucket: "month" }, columns, fallback)).toEqual({ kind: "date", columnId: "due", bucket: "month" });
});

test("the kanban defaults to the first status column", () => {
  expect(defaultKanbanGroupBy(columns)).toEqual({ kind: "column", columnId: "st" });
  expect(defaultKanbanGroupBy([notes])).toEqual({ kind: "groups" });
});

test("items move between sections only for board groups and status-like columns", () => {
  expect(canMoveItems({ kind: "groups" }, columns)).toBe(true);
  expect(canMoveItems({ kind: "column", columnId: "st" }, columns)).toBe(true);
  expect(canMoveItems({ kind: "column", columnId: "own" }, columns)).toBe(false);
  expect(canMoveItems({ kind: "date", columnId: "due", bucket: "week" }, columns)).toBe(false);
  const [working, , none] = sections({ kind: "column", columnId: "st" }, []);
  expect(moveTarget({ kind: "column", columnId: "st" }, working!, columns)).toEqual({ kind: "value", columnId: "st", value: "w" });
  expect(moveTarget({ kind: "column", columnId: "st" }, none!, columns)).toEqual({ kind: "value", columnId: "st", value: null });
  const [now] = sections({ kind: "groups" }, []);
  expect(moveTarget({ kind: "groups" }, now!, columns)).toEqual({ kind: "group", groupId: "g1" });
  expect(moveTarget({ kind: "column", columnId: "own" }, now!, columns)).toBeNull();
});

test("move options are the sections on screen: groups by position, or the column's labels, with where each one moves an item", () => {
  expect(moveOptions({ kind: "groups" }, board, columns)).toEqual([
    { id: "g1", name: "Now", color: g1.color, target: { kind: "group", groupId: "g1" } },
    { id: "g2", name: "Later", color: g2.color, target: { kind: "group", groupId: "g2" } },
  ]);
  expect(moveOptions({ kind: "column", columnId: "st" }, board, columns).map((o) => [o.name, o.target])).toEqual([
    ["Working on it", { kind: "value", columnId: "st", value: "w" }],
    ["Done", { kind: "value", columnId: "st", value: "d" }],
    ["No status", { kind: "value", columnId: "st", value: null }],
  ]);
});

test("no move options while grouped by a column items can't move between: a group move would land out of sight", () => {
  expect(moveOptions({ kind: "column", columnId: "own" }, board, columns)).toEqual([]);
  expect(moveOptions({ kind: "date", columnId: "due", bucket: "week" }, board, columns)).toEqual([]);
});

test("an item is already in its group, its label, or No status when its label is empty or gone", () => {
  const options = moveOptions({ kind: "column", columnId: "st" }, board, columns);
  const at = (item: Item) => options.filter((o) => isAtTarget(item, o.target, columns)).map((o) => o.name);
  expect(at(makeItem({ values: { st: "d" } }))).toEqual(["Done"]);
  expect(at(makeItem({ values: {} }))).toEqual(["No status"]);
  expect(at(makeItem({ values: { st: "gone" } }))).toEqual(["No status"]);
  expect(isAtTarget(makeItem({ groupId: "g1" }), { kind: "group", groupId: "g1" }, columns)).toBe(true);
  expect(isAtTarget(makeItem({ groupId: "g2" }), { kind: "group", groupId: "g1" }, columns)).toBe(false);
});

test("top-level items follow group order, then position", () => {
  const items = [makeItem({ id: "x", groupId: "g2", position: 1 }), makeItem({ id: "y", groupId: "g1", position: 2 }), makeItem({ id: "z", groupId: "g1", position: 1 }), makeItem({ id: "s", groupId: "g1", parentId: "z" })];
  expect(orderedTopItems(items, [g1, g2]).map((i) => i.id)).toEqual(["z", "y", "x"]);
});
