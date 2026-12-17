import { describe, expect, it } from "vitest";
import type { Group, Item } from "@/lib/types";
import { makeGroup, makeItem } from "@/test/fixtures";
import { buildRows } from "../rows";
import type { Section } from "../view/group-by";
import { groupDropTarget, groupStep } from "./group-order";

// Now: a, b, c. Later: d. Done (collapsed): e.
const now = makeGroup({ id: "now", name: "Now", position: 1 });
const later = makeGroup({ id: "later", name: "Later", position: 2 });
const done = makeGroup({ id: "done", name: "Done", position: 3 });
const items = (groupId: string, ...ids: string[]) => ids.map((id, i) => makeItem({ id, groupId, position: i + 1 }));
const section = (group: Group, list: Item[]): Section => ({ group, items: list, virtual: false, value: group.id });
const rows = buildRows({
  sections: [section(now, items("now", "a", "b", "c")), section(later, items("later", "d")), section(done, items("done", "e"))],
  subitems: new Map(), collapsed: new Set(["done"]), expanded: new Set(),
});

describe("groupDropTarget", () => {
  it("the rows this suite drags over", () => {
    expect(rows.map((r) => r.key)).toEqual([
      "g:now", "i:a", "i:b", "i:c", "ai:now", "sum:now", "g:later", "i:d", "ai:later", "sum:later", "g:done",
    ]);
  });

  it("lands before a group over the top half of it, with the bar above its header", () => {
    const spot = { anchor: { id: "now", side: "before" }, bar: { key: "g:now", edge: "top" } };
    expect(groupDropTarget(rows, "g:now", "before", "done")).toEqual(spot);
    expect(groupDropTarget(rows, "i:a", "after", "done")).toEqual(spot);
  });

  it("lands after a group over the bottom half of it, with the bar under its last row", () => {
    const spot = { anchor: { id: "now", side: "after" }, bar: { key: "sum:now", edge: "bottom" } };
    expect(groupDropTarget(rows, "i:c", "after", "done")).toEqual(spot);
    expect(groupDropTarget(rows, "sum:now", "before", "done")).toEqual(spot);
  });

  it("splits a folded group's one row in the middle", () => {
    expect(groupDropTarget(rows, "g:done", "before", "now")).toEqual({ anchor: { id: "done", side: "before" }, bar: { key: "g:done", edge: "top" } });
    expect(groupDropTarget(rows, "g:done", "after", "now")).toEqual({ anchor: { id: "done", side: "after" }, bar: { key: "g:done", edge: "bottom" } });
  });

  it("shows no landing spot where the group would stay in place", () => {
    expect(groupDropTarget(rows, "i:b", "before", "now")).toBeNull(); // over itself
    expect(groupDropTarget(rows, "g:later", "before", "now")).toBeNull(); // just before the next one
    expect(groupDropTarget(rows, "sum:now", "after", "later")).toBeNull(); // just after the previous one
  });

  it("ignores a row that is gone", () => expect(groupDropTarget(rows, "i:zzz", "before", "now")).toBeNull());
});

describe("groupStep", () => {
  it("passes the neighbour above or below", () => {
    expect(groupStep(rows, "later", -1)).toEqual({ id: "now", side: "before" });
    expect(groupStep(rows, "later", 1)).toEqual({ id: "done", side: "after" });
  });
  it("stops at the top and the bottom", () => {
    expect(groupStep(rows, "now", -1)).toBeNull();
    expect(groupStep(rows, "done", 1)).toBeNull();
  });
});
