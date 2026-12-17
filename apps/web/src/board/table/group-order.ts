import { ROW_HEIGHT, type Row } from "../rows";
import { neighbourAnchor, type DropAnchor } from "./reorder";
import type { DropBar, Side } from "./row-drag";

// Moving a board group up or down the table, by its handle or its menu. reorder.ts turns the landing spot into a
// position, as it does for columns.

/** Where a dragged group would land: next to which group, and where the drop bar is drawn. */
export interface GroupDropSpot { anchor: DropAnchor; bar: DropBar }

/** A group's id as a drag source, apart from the items' (the same as its row key). */
export const groupDragId = (groupId: string) => `g:${groupId}`;

const groupIds = (rows: Row[]) => rows.flatMap((r) => (r.kind === "group" ? [r.group.id] : []));

/**
 * The landing spot with the pointer on `side` of the row `overKey`: before the group under it over its top half (all
 * its rows), after it over its bottom half. Null where `groupId` would stay in place.
 */
export function groupDropTarget(rows: Row[], overKey: string, side: Side, groupId: string): GroupDropSpot | null {
  const over = rows.findIndex((r) => r.key === overKey);
  if (over < 0) return null;
  const id = rows[over]!.group.id;
  const block = rows.filter((r) => r.group.id === id);
  const height = (list: Row[]) => list.reduce((sum, r) => sum + ROW_HEIGHT[r.kind], 0);
  const above = height(block.slice(0, block.indexOf(rows[over]!))) + ROW_HEIGHT[rows[over]!.kind] * (side === "before" ? 0.25 : 0.75);
  const before = above < height(block) / 2;

  const order = groupIds(rows);
  const steps = order.indexOf(id) - order.indexOf(groupId);
  if (steps === 0 || steps === (before ? 1 : -1)) return null;
  return before
    ? { anchor: { id, side: "before" }, bar: { key: block[0]!.key, edge: "top" } }
    : { anchor: { id, side: "after" }, bar: { key: block.at(-1)!.key, edge: "bottom" } };
}

/** Move up (-1) or down (1) past the neighbouring group; null at the ends. */
export function groupStep(rows: Row[], groupId: string, step: -1 | 1): DropAnchor | null {
  return neighbourAnchor(groupIds(rows), groupId, step);
}
