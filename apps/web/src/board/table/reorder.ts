// Moving a column: its new position sits between its new neighbours (positions are floating point), so one
// columns.update moves it. The Item column isn't in these lists: it is always first.

export interface Positioned { id: string; position: number }
export interface DropAnchor { id: string; side: "before" | "after" }

export type Reorder = { position: number } | { renumber: Positioned[] };

/**
 * columns: one scope's columns in position order, hidden ones included. Returns the moved column's new position, or
 * every column renumbered 1, 2, 3 when no position fits strictly between the neighbours, or null when nothing moves.
 */
export function reorderPosition(columns: Positioned[], columnId: string, anchor: DropAnchor): Reorder | null {
  const from = columns.findIndex((c) => c.id === columnId);
  if (from < 0 || anchor.id === columnId || !columns.some((c) => c.id === anchor.id)) return null;
  const rest = columns.filter((c) => c.id !== columnId);
  const at = rest.findIndex((c) => c.id === anchor.id) + (anchor.side === "after" ? 1 : 0);
  if (at === from) return null; // same place
  const before = rest[at - 1];
  const after = rest[at];
  if (!before) return { position: after!.position - 1 };
  if (!after) return { position: before.position + 1 };
  const position = (before.position + after.position) / 2;
  if (position > before.position && position < after.position) return { position };
  const order = [...rest.slice(0, at), columns[from]!, ...rest.slice(at)];
  return { renumber: order.map((c, i) => ({ id: c.id, position: i + 1 })) };
}

/** Move left (-1) or right (1) past the next visible column; null at the ends. visible: ids in display order. */
export function neighbourAnchor(visible: string[], columnId: string, dir: -1 | 1): DropAnchor | null {
  const index = visible.indexOf(columnId);
  const next = index < 0 ? undefined : visible[index + dir];
  return next ? { id: next, side: dir < 0 ? "before" : "after" } : null;
}

/** Dropping on the left half of a header puts the column before it; the right half, after it. */
export function dropSide(clientX: number, rect: { left: number; width: number }): DropAnchor["side"] {
  return clientX < rect.left + rect.width / 2 ? "before" : "after";
}
