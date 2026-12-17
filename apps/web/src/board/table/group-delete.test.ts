import { expect, test } from "vitest";
import { makeItem } from "@/test/fixtures";
import { deleteGroupDescription, groupItemCounts } from "./group-delete";

test("counts a group's items and their subitems", () => {
  const items = [
    makeItem({ id: "a", groupId: "g1" }), makeItem({ id: "b", groupId: "g1" }), makeItem({ id: "c", groupId: "g2" }),
    makeItem({ id: "s", groupId: "g1", parentId: "a" }),
  ];
  expect(groupItemCounts(items, "g1")).toEqual({ items: 2, subitems: 1 });
  expect(groupItemCounts(items, "g3")).toEqual({ items: 0, subitems: 0 });
});

test("the confirm says how many items go with the group", () => {
  expect(deleteGroupDescription({ items: 0, subitems: 0 })).toBe("The group is empty. This can't be undone.");
  expect(deleteGroupDescription({ items: 1, subitems: 0 })).toBe("1 item is deleted with it. This can't be undone.");
  expect(deleteGroupDescription({ items: 3, subitems: 2 })).toBe("3 items and their 2 subitems are deleted with it. This can't be undone.");
  expect(deleteGroupDescription({ items: 2, subitems: 1 })).toBe("2 items and their 1 subitem are deleted with it. This can't be undone.");
});
