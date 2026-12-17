/** The table's checked rows (top-level items only), and the row a Shift-click ranges from. */
export interface Selection { ids: ReadonlySet<string>; anchor: string | null }
export const EMPTY_SELECTION: Selection = { ids: new Set(), anchor: null };

/** Turns one row on or off; it becomes the anchor a later Shift-click ranges from. */
export function toggleOne(sel: Selection, id: string): Selection {
  const ids = new Set(sel.ids);
  if (ids.has(id)) ids.delete(id);
  else ids.add(id);
  return { ids, anchor: id };
}

/** Shift-click: every row from the anchor to `id` in display order joins the selection. No usable anchor: a toggle. */
export function selectRange(sel: Selection, order: string[], id: string): Selection {
  const from = sel.anchor === null ? -1 : order.indexOf(sel.anchor);
  const to = order.indexOf(id);
  if (from < 0 || to < 0) return toggleOne(sel, id);
  const ids = new Set(sel.ids);
  for (const x of order.slice(Math.min(from, to), Math.max(from, to) + 1)) ids.add(x);
  return { ids, anchor: sel.anchor };
}

/** A group's checkbox: all of its rows on, or all off. */
export function setMany(sel: Selection, list: string[], on: boolean): Selection {
  const ids = new Set(sel.ids);
  for (const id of list) {
    if (on) ids.add(id);
    else ids.delete(id);
  }
  return { ids, anchor: sel.anchor };
}

/** Forgets rows that are gone (deleted, or moved off the board). Returns the same object when nothing changes. */
export function prune(sel: Selection, existing: ReadonlySet<string>): Selection {
  const kept = [...sel.ids].filter((id) => existing.has(id));
  if (kept.length === sel.ids.size) return sel;
  return { ids: new Set(kept), anchor: sel.anchor !== null && existing.has(sel.anchor) ? sel.anchor : null };
}

/** "1 item", "3 items": the count in the bulk bar's confirms, menus and undo labels. */
export function itemsLabel(count: number): string {
  return `${count} ${count === 1 ? "item" : "items"}`;
}
