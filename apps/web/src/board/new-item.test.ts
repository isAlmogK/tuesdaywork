import { expect, test } from "vitest";
import { makeColumn, makeGroup } from "@/test/fixtures";
import { NEW_ITEM_NAME, addRowAction, createPlace, firstGroupId, newItemTarget } from "./new-item";
import type { Section } from "./view/group-by";

test("New item goes to the group with the lowest position", () => {
  expect(firstGroupId([{ id: "b", position: 2 }, { id: "a", position: 1 }, { id: "c", position: 3 }])).toBe("a");
  expect(firstGroupId([])).toBeNull();
  expect(NEW_ITEM_NAME).toBe("New item");
});

const g1 = makeGroup({ id: "g1", position: 2 });
const g0 = makeGroup({ id: "g0", position: 1 });
const status = makeColumn({ id: "st", type: "status", settings: { labels: [{ id: "d", name: "Done", color: "green" }] } });
const people = makeColumn({ id: "pp", type: "people" });
const board = { groups: [g1, g0], columns: [status, people] };
const lane = (p: Partial<Section>): Section => ({ group: g1, items: [], virtual: false, value: g1.id, ...p });

test("a board group takes new items itself", () => {
  expect(newItemTarget({ kind: "groups" }, lane({}), board)).toEqual({ groupId: "g1" });
});

test("a status section adds to the first group with that label set; No status leaves it empty", () => {
  const done = lane({ group: makeGroup({ id: "v:st:d" }), virtual: true, value: "d" });
  const none = lane({ group: makeGroup({ id: "v:st:none" }), virtual: true, value: null });
  expect(newItemTarget({ kind: "column", columnId: "st" }, done, board)).toEqual({ groupId: "g0", values: { st: "d" } });
  expect(newItemTarget({ kind: "column", columnId: "st" }, none, board)).toEqual({ groupId: "g0" });
});

test("sections by person or date, and boards without groups, take no new items", () => {
  const byPerson = lane({ group: makeGroup({ id: "v:pp:u1" }), virtual: true, value: ["u1"] });
  expect(newItemTarget({ kind: "column", columnId: "pp" }, byPerson, board)).toBeNull();
  expect(newItemTarget({ kind: "date", columnId: "x", bucket: "week" }, byPerson, board)).toBeNull();
  const done = lane({ group: makeGroup({ id: "v:st:d" }), virtual: true, value: "d" });
  expect(newItemTarget({ kind: "column", columnId: "st" }, done, { ...board, groups: [] })).toBeNull();
});

test("the add row: Enter adds and stays open, blur keeps typed text, Esc cancels, blanks do nothing", () => {
  expect(addRowAction("  Write brief ", "enter")).toEqual({ kind: "create", name: "Write brief", keepOpen: true });
  expect(addRowAction("Write brief", "blur")).toEqual({ kind: "create", name: "Write brief", keepOpen: false });
  expect(addRowAction("Write brief", "escape")).toEqual({ kind: "cancel" });
  expect(addRowAction("   ", "enter")).toEqual({ kind: "none" });
  expect(addRowAction("", "blur")).toEqual({ kind: "none" });
});

test("a new item is sent to its group and a new subitem to its parent, both with their values", () => {
  expect(createPlace({ groupId: "g1", values: { st: "d" } })).toEqual({ groupId: "g1", values: { st: "d" } });
  expect(createPlace({ groupId: "g1", parentId: "p", values: { st: "d" } })).toEqual({ parentId: "p", values: { st: "d" } });
  expect(createPlace({ groupId: "g1", parentId: "p" })).toEqual({ parentId: "p" });
});
