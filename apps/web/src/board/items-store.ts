import type { Item } from "@/lib/types";

export const TEMP_PREFIX = "tmp-";
export const isTempId = (id: string) => id.startsWith(TEMP_PREFIX);

export type Op =
  | { kind: "create"; item: Item }
  | { kind: "update"; itemId: string; name?: string; values?: Record<string, unknown> }
  | { kind: "delete"; itemId: string }
  /** The item went to another board (items.moveToBoard), with its subitems: it leaves this one. */
  | { kind: "leave"; itemId: string }
  /** position: where it lands in the group (a duplicate under its original); left as it is when missing. */
  | { kind: "move"; itemId: string; groupId: string; position?: number }
  /** An update posted on the item: its comment count goes up by 1. */
  | { kind: "comment"; itemId: string }
  /** The same values on many items (the bulk bar). */
  | { kind: "bulkUpdate"; itemIds: string[]; values: Record<string, unknown> }
  /** Many items to a group, after its last item in the order given, as items.bulkMove puts them. */
  | { kind: "bulkMove"; itemIds: string[]; groupId: string }
  | { kind: "bulkDelete"; itemIds: string[] };

export interface ItemsState {
  confirmed: Record<string, Item>;
  pending: { opId: string; op: Op }[];
  /** How many changes the server has refused, so the header doesn't say Saved after one. */
  refused: number;
}

export type ItemsAction =
  | { type: "begin"; opId: string; op: Op }
  /** item: the server's item for a single edit; items: the server's items for a bulk one. */
  | { type: "commit"; opId: string; item?: Item; items?: Item[] }
  | { type: "rollback"; opId: string }
  | { type: "reset"; items: Item[] }
  | { type: "adopt"; item: Item };

export function initItems(items: Item[]): ItemsState {
  return { confirmed: Object.fromEntries(items.map((i) => [i.id, i])), pending: [], refused: 0 };
}

/** null clears a key, like core's items.update. */
function mergeValues(current: Record<string, unknown>, changes: Record<string, unknown> | undefined) {
  if (!changes) return current;
  const next = { ...current };
  for (const [k, v] of Object.entries(changes)) {
    if (v === null) delete next[k];
    else next[k] = v;
  }
  return next;
}

function removeWithSubitems(items: Record<string, Item>, itemId: string) {
  delete items[itemId];
  for (const item of Object.values(items)) if (item.parentId === itemId) delete items[item.id];
}

function moveWithSubitems(items: Record<string, Item>, itemId: string, groupId: string) {
  for (const item of Object.values(items)) {
    if (item.id === itemId || item.parentId === itemId) items[item.id] = { ...item, groupId };
  }
}

const inBatch = (ids: ReadonlySet<string>, item: Item) => ids.has(item.id) || (item.parentId !== null && ids.has(item.parentId));

/** items.bulkMove's order: after the group's last top-level item (before the move), one after another. One pass over
 *  the board however many items move: a big board with a big selection would otherwise scan it once per item. */
function bulkMove(items: Record<string, Item>, itemIds: string[], groupId: string) {
  const ids = new Set(itemIds);
  let top = 0;
  for (const item of Object.values(items)) {
    if (item.groupId === groupId && !item.parentId && !ids.has(item.id)) top = Math.max(top, item.position);
    if (inBatch(ids, item)) items[item.id] = { ...item, groupId };
  }
  itemIds.forEach((id, i) => {
    const moved = items[id];
    if (moved) items[id] = { ...moved, position: top + 1 + i };
  });
}

function bulkDelete(items: Record<string, Item>, itemIds: string[]) {
  const ids = new Set(itemIds);
  for (const item of Object.values(items)) if (inBatch(ids, item)) delete items[item.id];
}

function setValues(items: Record<string, Item>, itemId: string, name: string | undefined, values: Record<string, unknown> | undefined) {
  const current = items[itemId];
  if (current) items[itemId] = { ...current, name: name ?? current.name, values: mergeValues(current.values, values) };
}

function addComment(items: Record<string, Item>, itemId: string) {
  const current = items[itemId];
  if (current) items[itemId] = { ...current, commentCount: current.commentCount + 1 };
}

/**
 * A server item, keeping the comment count already confirmed. Only comment ops and a reload move the count: an edit's
 * reply may be computed before or after a pending update is saved, so taking its count would lose or double one.
 */
function withKeptCount(items: Record<string, Item>, item: Item): Item {
  const current = items[item.id];
  return current ? { ...item, commentCount: current.commentCount } : item;
}

function applyOp(items: Record<string, Item>, op: Op) {
  if (op.kind === "create") items[op.item.id] = op.item;
  else if (op.kind === "comment") addComment(items, op.itemId);
  else if (op.kind === "delete" || op.kind === "leave") removeWithSubitems(items, op.itemId);
  else if (op.kind === "move") {
    moveWithSubitems(items, op.itemId, op.groupId);
    const moved = items[op.itemId];
    if (moved && op.position !== undefined) items[op.itemId] = { ...moved, position: op.position };
  } else if (op.kind === "bulkUpdate") for (const id of op.itemIds) setValues(items, id, undefined, op.values);
  else if (op.kind === "bulkMove") bulkMove(items, op.itemIds, op.groupId);
  else if (op.kind === "bulkDelete") bulkDelete(items, op.itemIds);
  else setValues(items, op.itemId, op.name, op.values);
}

export function itemsReducer(state: ItemsState, action: ItemsAction): ItemsState {
  switch (action.type) {
    case "begin":
      return { ...state, pending: [...state.pending, { opId: action.opId, op: action.op }] };
    case "rollback":
      return { ...state, pending: state.pending.filter((p) => p.opId !== action.opId), refused: state.refused + 1 };
    case "reset":
      return { ...state, confirmed: initItems(action.items).confirmed };
    case "adopt":
      // The server changed an item outside an op (a file added to or removed from a Files cell).
      return { ...state, confirmed: { ...state.confirmed, [action.item.id]: withKeptCount(state.confirmed, action.item) } };
    case "commit": {
      const entry = state.pending.find((p) => p.opId === action.opId);
      if (!entry) return state;
      const confirmed = { ...state.confirmed };
      // A leave's reply is the item on its new board: it is not stored here.
      if (entry.op.kind === "delete" || entry.op.kind === "leave") removeWithSubitems(confirmed, entry.op.itemId);
      else if (entry.op.kind === "bulkDelete") bulkDelete(confirmed, entry.op.itemIds);
      // comments.create returns the comment, not the item, so the saved count is the one shown. A reload brings the true count.
      else if (entry.op.kind === "comment") addComment(confirmed, entry.op.itemId);
      else {
        // Core moves the subitems with their parent; the server returns only the parent.
        if (entry.op.kind === "move") moveWithSubitems(confirmed, entry.op.itemId, entry.op.groupId);
        if (entry.op.kind === "bulkMove") {
          const ids = new Set(entry.op.itemIds);
          const { groupId } = entry.op;
          for (const item of Object.values(confirmed)) if (inBatch(ids, item)) confirmed[item.id] = { ...item, groupId };
        }
        if (action.item) confirmed[action.item.id] = withKeptCount(confirmed, action.item);
        for (const item of action.items ?? []) confirmed[item.id] = withKeptCount(confirmed, item);
      }
      return { ...state, confirmed, pending: state.pending.filter((p) => p.opId !== action.opId) };
    }
  }
}

/** Confirmed items with every pending op applied in order: what the user sees. */
export function viewItems(state: ItemsState): Record<string, Item> {
  if (state.pending.length === 0) return state.confirmed;
  const items = { ...state.confirmed };
  for (const { op } of state.pending) applyOp(items, op);
  return items;
}

/** items.create's name limit. */
export const NAME_LIMIT = 500;

/** Duplicate's name: "<name> copy", the name cut so the whole stays within the limit. */
export function duplicateName(name: string): string {
  const suffix = " copy";
  return `${name.slice(0, NAME_LIMIT - suffix.length)}${suffix}`;
}

/**
 * Where a duplicate goes so it sits directly under `original`: halfway to the next sibling's position. null when the
 * original is last (the copy is added at the end already) or no number fits between the two.
 */
export function positionAfter(original: Item, siblings: Item[]): number | null {
  let next = Infinity;
  for (const s of siblings) if (s.position > original.position && s.position < next) next = s.position;
  if (next === Infinity) return null;
  const mid = (original.position + next) / 2;
  return mid > original.position && mid < next ? mid : null;
}

export function sameValue(a: unknown, b: unknown): boolean {
  return JSON.stringify(a ?? null) === JSON.stringify(b ?? null);
}
