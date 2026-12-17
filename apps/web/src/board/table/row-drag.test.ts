import { describe, expect, it } from "vitest";
import type { Group, Item } from "@/lib/types";
import { makeGroup, makeItem } from "@/test/fixtures";
import { buildRows } from "../rows";
import { subitemsByParent } from "../view/apply";
import type { Section } from "../view/group-by";
import { changesOrder, displayedIds, draggedIds, dropPositions, dropTarget, siblingIndex } from "./row-drag";

const at = (...positions: number[]) => positions.map((position, i) => ({ id: `s${i}`, position }));
const rising = (xs: number[]) => xs.every((x, i) => i === 0 || x > xs[i - 1]!);

describe("dropPositions", () => {
  it("lands between two neighbours", () => {
    const [p] = dropPositions(at(1, 2, 3), 1, 1);
    expect(p).toBeGreaterThan(1);
    expect(p).toBeLessThan(2);
  });
  it("lands before the first and after the last", () => {
    expect(dropPositions(at(1, 2), 0, 1)[0]).toBeLessThan(1);
    expect(dropPositions(at(1, 2), 2, 1)[0]).toBeGreaterThan(2);
  });
  it("fills an empty group from 1", () => expect(dropPositions([], 0, 3)).toEqual([1, 2, 3]));
  it("keeps several rows in order inside the gap", () => {
    const ps = dropPositions(at(1, 2), 1, 3);
    expect(ps).toHaveLength(3);
    expect(rising([1, ...ps, 2])).toBe(true);
  });
  it("clamps an index past the end", () => expect(dropPositions(at(5), 9, 1)[0]).toBeGreaterThan(5));
  it("keeps several rows in order before the first", () => {
    const ps = dropPositions(at(1, 2), 0, 3);
    expect(rising([...ps, 1])).toBe(true);
  });
});

// Now: a, b (expanded: subitem s), c. Later: d. Done (collapsed): e.
const now = makeGroup({ id: "now", name: "Now", position: 1 });
const later = makeGroup({ id: "later", name: "Later", position: 2 });
const done = makeGroup({ id: "done", name: "Done", position: 3 });
const a = makeItem({ id: "a", groupId: "now", position: 1 });
const b = makeItem({ id: "b", groupId: "now", position: 2 });
const c = makeItem({ id: "c", groupId: "now", position: 3 });
const s = makeItem({ id: "s", groupId: "now", parentId: "b", position: 1 });
const d = makeItem({ id: "d", groupId: "later", position: 1 });
const e = makeItem({ id: "e", groupId: "done", position: 1 });
const section = (group: Group, items: Item[]): Section => ({ group, items, virtual: false, value: group.id });
const sections = [section(now, [a, b, c]), section(later, [d]), section(done, [e])];
const rows = buildRows({ sections, subitems: subitemsByParent([a, b, c, s, d, e]), collapsed: new Set(["done"]), expanded: new Set(["b"]) });
const none = new Set<string>();

describe("dropTarget", () => {
  it("the rows this suite drags over", () => {
    expect(rows.map((r) => r.key)).toEqual([
      "g:now", "i:a", "i:b", "sh:b", "i:s", "as:b", "i:c", "ai:now", "sum:now", "g:later", "i:d", "ai:later", "sum:later", "g:done",
    ]);
  });

  it("lands before or after an item row, in that row's group", () => {
    expect(dropTarget(rows, "i:a", "before", none)).toEqual({ groupId: "now", index: 0, bar: { key: "i:a", edge: "top" } });
    expect(dropTarget(rows, "i:a", "after", none)).toEqual({ groupId: "now", index: 1, bar: { key: "i:a", edge: "bottom" } });
    expect(dropTarget(rows, "i:d", "after", none)).toEqual({ groupId: "later", index: 1, bar: { key: "i:d", edge: "bottom" } });
  });

  it("lands after an expanded item below its subitems, never among them", () => {
    expect(dropTarget(rows, "i:b", "after", none)).toEqual({ groupId: "now", index: 2, bar: { key: "as:b", edge: "bottom" } });
  });

  it("counts slots without the dragged rows", () => {
    expect(dropTarget(rows, "i:c", "before", new Set(["a"]))).toMatchObject({ groupId: "now", index: 1 });
    // Over a dragged row both halves are the same slot.
    expect(dropTarget(rows, "i:b", "before", new Set(["b"]))).toMatchObject({ index: 1 });
    expect(dropTarget(rows, "i:b", "after", new Set(["b"]))).toMatchObject({ index: 1 });
  });

  it("over a group header: the start of that group", () => {
    expect(dropTarget(rows, "g:later", "after", none)).toEqual({ groupId: "later", index: 0, bar: { key: "g:later", edge: "bottom" } });
    expect(dropTarget(rows, "g:later", "before", none)).toMatchObject({ groupId: "later", index: 0 });
  });

  it("over a collapsed group's header: the end of that group", () => {
    expect(dropTarget(rows, "g:done", "before", none)).toEqual({ groupId: "done", index: 0, bar: { key: "g:done", edge: "bottom" }, end: true });
  });

  it("over a group's add row or summary: the end of that group", () => {
    const end = { groupId: "now", index: 3, bar: { key: "ai:now", edge: "top" }, end: true };
    expect(dropTarget(rows, "ai:now", "before", none)).toEqual(end);
    expect(dropTarget(rows, "sum:now", "after", none)).toEqual(end);
    expect(dropTarget(rows, "ai:later", "after", new Set(["d"]))).toMatchObject({ groupId: "later", index: 0, end: true });
  });

  it("over a subitem block: the nearest slot outside it", () => {
    expect(dropTarget(rows, "sh:b", "before", none)).toEqual({ groupId: "now", index: 1, bar: { key: "i:b", edge: "top" } });
    expect(dropTarget(rows, "i:s", "after", none)).toEqual({ groupId: "now", index: 2, bar: { key: "as:b", edge: "bottom" } });
    expect(dropTarget(rows, "as:b", "before", none)).toMatchObject({ index: 2 });
  });

  it("sections only: any row lands on its section's header", () => {
    expect(dropTarget(rows, "i:c", "before", none, true)).toEqual({ groupId: "now", index: 0, bar: { key: "g:now", edge: "bottom" } });
    expect(dropTarget(rows, "sum:later", "after", none, true)).toMatchObject({ groupId: "later", bar: { key: "g:later" } });
  });

  it("null for a row that isn't there", () => expect(dropTarget(rows, "i:zzz", "before", none)).toBeNull());
});

describe("displayedIds and siblingIndex", () => {
  it("lists a group's top-level rows as shown, without the dragged ones", () => {
    expect(displayedIds(rows, "now", none)).toEqual(["a", "b", "c"]);
    expect(displayedIds(rows, "now", new Set(["b"]))).toEqual(["a", "c"]);
    expect(displayedIds(rows, "done", none)).toEqual([]);
  });

  // A filter hides h1 and h2: the group holds a, h1, b, h2 by position, and shows a and b.
  const siblings = [{ id: "a", position: 1 }, { id: "h1", position: 2 }, { id: "b", position: 3 }, { id: "h2", position: 4 }];
  it("puts a slot before the shown row it precedes", () => {
    expect(siblingIndex(["a", "b"], siblings, 0)).toBe(0);
    expect(siblingIndex(["a", "b"], siblings, 1)).toBe(2);
  });
  it("puts the last slot right after the last shown row", () => expect(siblingIndex(["a", "b"], siblings, 2)).toBe(3));
  it("puts the end slot after every item", () => expect(siblingIndex(["a", "b"], siblings, 2, true)).toBe(4));
  it("goes to the end when nothing shows", () => expect(siblingIndex([], siblings, 0)).toBe(4));
});

describe("draggedIds", () => {
  it("drags just the row when it isn't selected", () => expect(draggedIds("b", new Set(["a", "c"]), ["a", "b", "c"])).toEqual(["b"]));
  it("drags every selected row in display order", () => {
    expect(draggedIds("c", new Set(["c", "a"]), ["a", "b", "c"])).toEqual(["a", "c"]);
  });
  it("keeps selected rows the view doesn't show, after the rest", () => {
    expect(draggedIds("a", new Set(["x", "a"]), ["a", "b"])).toEqual(["a", "x"]);
  });
});

describe("changesOrder", () => {
  const items = [a, b, c, s, d];
  it("is false when the rows keep their group and order", () => {
    expect(changesOrder(items, ["b"], "now", [2.5])).toBe(false);
    expect(changesOrder(items, ["a", "b"], "now", [0.1, 0.2])).toBe(false);
  });
  it("is true when the order changes", () => expect(changesOrder(items, ["a"], "now", [2.5])).toBe(true));
  it("is true when a row changes group", () => expect(changesOrder(items, ["d"], "now", [9])).toBe(true));
});
