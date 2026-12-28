/** The table's checked rows (items or subitems, never both), and the row a Shift-click ranges from. */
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

/** The rows that can be selected, in display order: saved top-level items, and the subitems of expanded ones. */
export interface SelectableRows { items: readonly string[]; subitems: readonly string[] }

/**
 * A selection holds items or subitems, never both, as they have different columns and only items move. So a row of the
 * other kind starts a new selection. The result is what `id` can join.
 */
function joinable(sel: Selection, { subitems }: SelectableRows, id: string): Selection {
  const [first] = sel.ids;
  return first === undefined || subitems.includes(first) === subitems.includes(id) ? sel : EMPTY_SELECTION;
}

/** Ticking a row's checkbox (range: with Shift held). */
export function checkRow(sel: Selection, rows: SelectableRows, id: string, range: boolean): Selection {
  const from = joinable(sel, rows, id);
  return range ? selectRange(from, [...(rows.subitems.includes(id) ? rows.subitems : rows.items)], id) : toggleOne(from, id);
}

/** A group's checkbox: its items on or off. Turning them on replaces selected subitems. */
export function setItems(sel: Selection, rows: SelectableRows, list: string[], on: boolean): Selection {
  return setMany(list[0] === undefined ? sel : joinable(sel, rows, list[0]), list, on);
}

/** Shift+↑/↓: the rows the cursor leaves and reaches join, except those of the other kind, which it passes over. */
export function extendTo(sel: Selection, rows: SelectableRows, list: string[]): Selection {
  const [kind = list[0]] = sel.ids;
  if (kind === undefined) return sel;
  const same = list.filter((id) => rows.subitems.includes(id) === rows.subitems.includes(kind));
  if (same.length === 0) return sel;
  const next = setMany(sel, same, true);
  return next.anchor === null ? { ...next, anchor: same[0]! } : next;
}

/** Forgets rows that are gone (deleted, or moved off the board). Returns the same object when nothing changes. */
export function prune(sel: Selection, existing: ReadonlySet<string>): Selection {
  const kept = [...sel.ids].filter((id) => existing.has(id));
  if (kept.length === sel.ids.size) return sel;
  return { ids: new Set(kept), anchor: sel.anchor !== null && existing.has(sel.anchor) ? sel.anchor : null };
}

/** "1 item", "3 subitems": the count in the bulk bar's confirms, menus and undo labels. */
export function itemsLabel(count: number, noun: "item" | "subitem" = "item"): string {
  return `${count} ${count === 1 ? noun : `${noun}s`}`;
}
