import { createContext } from "react";
import type { Item } from "@/lib/types";
import type { Row } from "../rows";

export interface Positioned { id: string; position: number }

/**
 * New positions for `count` dragged rows landing at `index` among `siblings` (the target group's top-level items in
 * position order, without the dragged ones). Positions are floating point: the rows spread evenly in the gap.
 */
export function dropPositions(siblings: Positioned[], index: number, count: number): number[] {
  const at = Math.max(0, Math.min(index, siblings.length));
  const before = siblings[at - 1]?.position;
  const after = siblings[at]?.position;
  const steps = Array.from({ length: count }, (_, i) => i + 1);
  if (before === undefined && after === undefined) return steps;
  if (before === undefined) return steps.map((k) => after! - (count - k + 1));
  if (after === undefined) return steps.map((k) => before + k);
  return steps.map((k) => before + ((after - before) * k) / (count + 1));
}

export type Side = "before" | "after";

/** Where the drop bar is drawn: the top or bottom edge of a row. */
export interface DropBar { key: string; edge: "top" | "bottom" }

/**
 * Where a drag would land. index: the slot among the group's top-level rows as the view shows them, without the
 * dragged ones. end: the end of the group, after every item in it (shown or not).
 */
export interface DropSpot { groupId: string; index: number; bar: DropBar; end?: true }

const isTop = (row: Row | undefined): row is Extract<Row, { kind: "item" }> => row?.kind === "item" && row.depth === 0;

/** A top-level row's last row: itself, or the end of its subitem block when it is expanded. */
function blockEnd(rows: Row[], index: number): number {
  const parentId = (rows[index] as Extract<Row, { kind: "item" }>).item.id;
  let end = index;
  for (let i = index + 1; i < rows.length; i++) {
    const row = rows[i]!;
    const inBlock = row.kind === "item" ? row.depth === 1 && row.item.parentId === parentId
      : (row.kind === "subitem-header" || row.kind === "add-subitem") && row.parentId === parentId;
    if (!inBlock) break;
    end = i;
  }
  return end;
}

/**
 * Where rows dragged over `overKey` (the half of it given by `side`) land, from the grid's rows as displayed (filters
 * applied, folded groups, subitems in between); null where nothing can land. Over an item: before or after it in its
 * group (after its subitems when expanded). Over a group header: the start of the group, or its end when folded. Over
 * the add row or the summary: the end. Over a subitem block: the nearest slot outside it, so a top-level row never
 * lands among subitems. sectionsOnly: rows aren't reordered (grouped by a column), so any row means its section.
 */
export function dropTarget(rows: Row[], overKey: string, side: Side, dragged: ReadonlySet<string>, sectionsOnly = false): DropSpot | null {
  const i = rows.findIndex((r) => r.key === overKey);
  if (i < 0) return null;
  let start = i;
  while (start >= 0 && rows[start]!.kind !== "group") start--;
  if (start < 0) return null;
  const header = rows[start] as Extract<Row, { kind: "group" }>;
  const groupId = header.group.id;
  if (sectionsOnly) return { groupId, index: 0, bar: { key: header.key, edge: "bottom" } };

  let stop = start + 1;
  while (stop < rows.length && rows[stop]!.kind !== "group") stop++;
  // How many top-level rows (not dragged) come before row `j` in the group.
  const slotAt = (j: number) => {
    let n = 0;
    for (let k = start + 1; k < j; k++) {
      const row = rows[k];
      if (isTop(row) && !dragged.has(row.item.id)) n++;
    }
    return n;
  };
  const before = (j: number): DropSpot => ({ groupId, index: slotAt(j), bar: { key: rows[j]!.key, edge: "top" } });
  const after = (j: number): DropSpot => {
    const last = blockEnd(rows, j);
    return { groupId, index: slotAt(last + 1), bar: { key: rows[last]!.key, edge: "bottom" } };
  };
  const end = (): DropSpot => {
    let tail = start + 1;
    while (tail < stop && rows[tail]!.kind !== "add-item" && rows[tail]!.kind !== "summary") tail++;
    const bar: DropBar = tail < stop ? { key: rows[tail]!.key, edge: "top" } : { key: rows[stop - 1]!.key, edge: "bottom" };
    return { groupId, index: slotAt(stop), bar, end: true };
  };

  const row = rows[i]!;
  switch (row.kind) {
    case "group":
      return row.collapsed ? end() : { groupId, index: 0, bar: { key: row.key, edge: "bottom" } };
    case "add-item":
    case "summary":
      return end();
    case "item":
      if (row.depth === 0) return side === "before" ? before(i) : after(i);
      break;
  }
  // A subitem, the subitems' header or their add row: the slot above or below the parent's block, whichever is nearer.
  let parent = i;
  while (parent > start && !isTop(rows[parent])) parent--;
  if (!isTop(rows[parent])) return null;
  const last = blockEnd(rows, parent);
  const up = i - parent + (side === "after" ? 1 : 0);
  const down = last - i + (side === "before" ? 1 : 0);
  return up < down ? before(parent) : after(parent);
}

/** A group's top-level rows as the grid shows them, without the dragged ones. */
export function displayedIds(rows: Row[], groupId: string, dragged: ReadonlySet<string>): string[] {
  const ids: string[] = [];
  for (const row of rows) if (isTop(row) && row.group.id === groupId && !dragged.has(row.item.id)) ids.push(row.item.id);
  return ids;
}

/**
 * The index in `siblings` (all of the group's top-level items by position, without the dragged ones) for slot `index`
 * among `displayed`: before the shown row there, else right after the last shown row. Items a filter hides stay where
 * they are. end: after every sibling.
 */
export function siblingIndex(displayed: string[], siblings: Positioned[], index: number, end = false): number {
  if (end) return siblings.length;
  const next = displayed[index];
  const nextAt = next === undefined ? -1 : siblings.findIndex((s) => s.id === next);
  if (nextAt >= 0) return nextAt;
  const prev = displayed[Math.min(index, displayed.length) - 1];
  const prevAt = prev === undefined ? -1 : siblings.findIndex((s) => s.id === prev);
  return prevAt >= 0 ? prevAt + 1 : siblings.length;
}

/**
 * What a drag picks up: the row alone, or, when it is selected, every selected row in display order (selected rows the
 * view doesn't show come last).
 */
export function draggedIds(sourceId: string, selected: ReadonlySet<string>, displayOrder: string[]): string[] {
  if (!selected.has(sourceId)) return [sourceId];
  const shown = displayOrder.filter((id) => selected.has(id));
  const seen = new Set(shown);
  return [...shown, ...[...selected].filter((id) => !seen.has(id))];
}

/** Whether moving `ids` to `groupId` at `positions` changes anything: a group, or the group's order. */
export function changesOrder(items: Item[], ids: string[], groupId: string, positions: number[]): boolean {
  const next = new Map(ids.map((id, i) => [id, positions[i]!]));
  const byId = new Map(items.map((i) => [i.id, i]));
  if (ids.some((id) => byId.get(id)?.groupId !== groupId)) return true;
  const group = items.filter((i) => i.groupId === groupId && !i.parentId);
  const order = (position: (i: Item) => number) => [...group].sort((x, y) => position(x) - position(y)).map((i) => i.id).join("\n");
  return order((i) => i.position) !== order((i) => next.get(i.id) ?? i.position);
}

/**
 * What the table tells its rows about dragging. enabled: rows have a handle (the board's groups, or a status-like
 * column's sections). reorder: rows can be reordered (grouped by the board's groups), not only moved between
 * sections. blocked: why the handle is off right now (its tooltip), or null. canStep/step: the row menu's Move up and
 * Move down. They read the latest rows, so the value changes only with enabled, reorder and blocked.
 */
export interface RowDragApi {
  enabled: boolean;
  reorder: boolean;
  blocked: string | null;
  /** A hidden sentence on each handle that says how to move rows without dragging. */
  hintId: string;
  canStep(itemId: string, step: -1 | 1): boolean;
  step(itemId: string, step: -1 | 1): void;
}

export const RowDragContext = createContext<RowDragApi | null>(null);
