import { expect, test } from "vitest";
import type { Group, Item } from "@/lib/types";
import { makeColumn, makeGroup, makeItem } from "@/test/fixtures";
import { ROW_HEIGHT, buildRows } from "./rows";
import { subitemsByParent } from "./view/apply";
import { buildSections, type Section } from "./view/group-by";
import type { GroupBy } from "./view/types";

const g1 = makeGroup({ id: "g1", name: "Now", position: 1 });
const g2 = makeGroup({ id: "g2", name: "Later", position: 2 });
const a = makeItem({ id: "a", groupId: "g1", position: 2, name: "B task" });
const b = makeItem({ id: "b", groupId: "g1", position: 1, name: "A task" });
const c = makeItem({ id: "c", groupId: "g2", position: 1 });
const sub = makeItem({ id: "s", groupId: "g1", parentId: "a", position: 1 });
const none = new Set<string>();
const subitems = subitemsByParent([a, b, c, sub]);
const section = (group: Group, items: Item[], virtual = false): Section => ({ group, items, virtual, value: virtual ? null : group.id });

test("each section: header, its items in the given order, an add row and a summary", () => {
  const rows = buildRows({ sections: [section(g1, [b, a]), section(g2, [c])], subitems, collapsed: none, expanded: none });
  expect(rows.map((r) => r.key)).toEqual(["g:g1", "i:b", "i:a", "ai:g1", "sum:g1", "g:g2", "i:c", "ai:g2", "sum:g2"]);
  expect(rows[2]).toMatchObject({ kind: "item", subitemCount: 1, expanded: false });
  expect(rows[3]).toMatchObject({ kind: "add-item", target: { groupId: "g1" } });
  expect(rows[4]).toMatchObject({ kind: "summary", items: [b, a] });
  expect(rows[0]).toMatchObject({ kind: "group", virtual: false, count: 2 });
});

test("a collapsed section shows only its header with the item count", () => {
  const rows = buildRows({ sections: [section(g1, [a, b])], subitems, collapsed: new Set(["g1"]), expanded: none });
  expect(rows).toEqual([expect.objectContaining({ kind: "group", count: 2, collapsed: true })]);
});

test("an expanded item shows a subitem header, its subitems and an add-subitem row", () => {
  const rows = buildRows({ sections: [section(g1, [a])], subitems, collapsed: none, expanded: new Set(["a"]) });
  expect(rows.map((r) => r.key)).toEqual(["g:g1", "i:a", "sh:a", "i:s", "as:a", "ai:g1", "sum:g1"]);
  expect(rows[3]).toMatchObject({ kind: "item", depth: 1 });
});

test("sections built from a column have no add-item row", () => {
  const done = makeGroup({ id: "v:st:d", name: "Done" });
  const rows = buildRows({ sections: [section(done, [a], true)], subitems, collapsed: none, expanded: none });
  expect(rows.map((r) => r.key)).toEqual(["g:v:st:d", "i:a", "sum:v:st:d"]);
  expect(rows[0]).toMatchObject({ kind: "group", virtual: true });
});

test("rows are 40px tall, group headers 48px (readability)", () => {
  expect(ROW_HEIGHT).toEqual({ group: 48, item: 40, "subitem-header": 36, "add-subitem": 36, "add-item": 40, summary: 40 });
});

test("building rows for 5,000 items takes well under 50 ms", () => {
  const items = Array.from({ length: 5000 }, (_, i) => makeItem({ id: `x${i}`, groupId: i % 2 ? "g1" : "g2", position: i }));
  const sections = [section(g1, items.filter((i) => i.groupId === "g1")), section(g2, items.filter((i) => i.groupId === "g2"))];
  const start = performance.now();
  expect(buildRows({ sections, subitems: new Map(), collapsed: none, expanded: none })).toHaveLength(5006);
  expect(performance.now() - start).toBeLessThan(50);
});

test("an empty group has its add row last and no summary row", () => {
  const rows = buildRows({ sections: [section(g1, [])], subitems, collapsed: none, expanded: none });
  expect(rows.map((r) => r.key)).toEqual(["g:g1", "ai:g1"]);
});

test("addTarget gives a column's section an add row that carries where the item goes", () => {
  const done = makeGroup({ id: "v:st:d", name: "Done" });
  const target = { groupId: "g1", values: { st: "d" } };
  const rows = buildRows({ sections: [section(done, [a], true)], subitems, collapsed: none, expanded: none, addTarget: () => target });
  expect(rows.map((r) => r.key)).toEqual(["g:v:st:d", "i:a", "ai:v:st:d", "sum:v:st:d"]);
  expect(rows[2]).toMatchObject({ kind: "add-item", target });
  expect(buildRows({ sections: [section(g1, [a])], subitems, collapsed: none, expanded: none, addTarget: () => null }).some((r) => r.kind === "add-item")).toBe(false);
});

test("every section with items ends with a summary row, whatever the board is grouped by", () => {
  const status = makeColumn({ id: "st", type: "status", title: "Status", settings: { labels: [{ id: "d", name: "Done", color: "green" }] } });
  const due = makeColumn({ id: "due", type: "date", title: "Due" });
  const items = [
    makeItem({ id: "p", groupId: "g1", values: { st: "d", due: { date: "2026-11-12" } } }),
    makeItem({ id: "q", groupId: "g2", values: {} }),
  ];
  const groupings: GroupBy[] = [{ kind: "groups" }, { kind: "column", columnId: "st" }, { kind: "date", columnId: "due", bucket: "week" }];
  for (const groupBy of groupings) {
    const list = buildSections({ groupBy, items, board: { id: "b1", groups: [g1, g2] }, columns: [status, due], members: [], today: new Date(2026, 10, 14) });
    const rows = buildRows({ sections: list, subitems: new Map(), collapsed: none, expanded: none });
    const summaries = rows.filter((r) => r.kind === "summary");
    const filled = list.filter((s) => s.items.length > 0);
    expect(summaries.map((r) => r.group.id)).toEqual(filled.map((s) => s.group.id));
    for (const s of filled) {
      const end = rows.findIndex((r) => r.key === `sum:${s.group.id}`);
      expect(rows[end]).toMatchObject({ kind: "summary", items: s.items });
      const next = rows[end + 1];
      expect(next === undefined || next.kind === "group").toBe(true);
    }
  }
});
