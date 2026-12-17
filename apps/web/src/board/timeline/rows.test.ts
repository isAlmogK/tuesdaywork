import { expect, test } from "vitest";
import type { Group, Item } from "@/lib/types";
import { makeGroup, makeItem } from "@/test/fixtures";
import type { Section } from "../view/group-by";
import { TIMELINE_ROW_HEIGHT, timelineRows } from "./rows";

const g1 = makeGroup({ id: "g1", name: "Now", position: 1 });
const g2 = makeGroup({ id: "g2", name: "Later", position: 2 });
const a = makeItem({ id: "a", groupId: "g1", position: 1 });
const b = makeItem({ id: "b", groupId: "g1", position: 2 });
const section = (group: Group, items: Item[], virtual = false): Section => ({ group, items, virtual, value: virtual ? null : group.id });

test("each section is its header and its items, in the given order, with no add or summary rows", () => {
  const rows = timelineRows([section(g1, [b, a]), section(g2, [])], new Set());
  expect(rows.map((r) => r.key)).toEqual(["g:g1", "i:b", "i:a", "g:g2"]);
  expect(rows[0]).toMatchObject({ kind: "group", count: 2, collapsed: false, virtual: false });
  expect(rows[1]).toMatchObject({ kind: "item", item: b, group: g1 });
});

test("a collapsed section keeps its header and count; empty sections from a column are dropped", () => {
  const label = makeGroup({ id: "s:done", name: "Done" });
  const rows = timelineRows([section(g1, [a, b]), section(label, [], true)], new Set(["g1"]));
  expect(rows).toEqual([expect.objectContaining({ key: "g:g1", count: 2, collapsed: true })]);
});

test("rows are as tall as the table's", () => {
  expect(TIMELINE_ROW_HEIGHT).toEqual({ group: 48, item: 40 });
});
