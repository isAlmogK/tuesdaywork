import type { Column, Group, Item } from "@/lib/types";

let n = 0;
const nextId = (prefix: string) => `${prefix}-${++n}`;

export function makeGroup(p: Partial<Group> = {}): Group {
  return { id: nextId("g"), boardId: "b1", name: "Tasks", color: "blue", position: 1, ...p };
}

export function makeItem(p: Partial<Item> = {}): Item {
  return {
    id: nextId("i"), boardId: "b1", groupId: "g1", parentId: null, name: "Item", position: 1, values: {},
    createdAt: "2026-11-14T10:00:00.000Z", updatedAt: "2026-11-14T10:00:00.000Z", createdBy: null, commentCount: 0, ...p,
  };
}

export function makeColumn(p: Partial<Column> = {}): Column {
  return { id: nextId("c"), boardId: "b1", scope: "item", type: "text", title: "Text", settings: {}, position: 1, ...p };
}
