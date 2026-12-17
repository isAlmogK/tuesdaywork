export type InboxKeyResult =
  | { kind: "none" }
  | { kind: "move"; cursor: string }
  | { kind: "open" | "read"; id: string }
  | { kind: "clear"; id: string; next: string | null };

interface ListKey { key: string; metaKey: boolean; ctrlKey: boolean; altKey: boolean; target: EventTarget | null; currentTarget: EventTarget | null }

// Menus, dialogs and listboxes handle their own keys (Enter on a menu item, typeahead).
const OWNS_KEYS = '[role="menu"],[role="menuitem"],[role="dialog"],[role="alertdialog"],[role="listbox"]';

/**
 * Whether a key pressed in the Inbox list is the list's: not with a modifier, not typed into a field, a menu or a dialog,
 * and not from outside the list (React sends a portal's keys, such as an open menu's, up through the list). Enter on a
 * focused button or link is that element's.
 */
export function listOwnsKey(e: ListKey): boolean {
  if (e.metaKey || e.ctrlKey || e.altKey) return false;
  const el = e.target as { tagName?: string; isContentEditable?: boolean; closest?(s: string): unknown } | null;
  const list = e.currentTarget as { contains?(n: unknown): boolean } | null;
  if (!el || !list?.contains?.(el)) return false;
  if (el.isContentEditable || ["INPUT", "TEXTAREA", "SELECT"].includes(el.tagName ?? "")) return false;
  if (typeof el.closest === "function" && el.closest(OWNS_KEYS)) return false;
  return !(e.key === "Enter" && (el.tagName === "BUTTON" || el.tagName === "A"));
}

/** What a key does in the Inbox list: j and k move, Enter opens, e marks read, # clears and moves to the next entry. */
export function inboxKey(key: string, ids: string[], cursor: string | null): InboxKeyResult {
  if (ids.length === 0) return { kind: "none" };
  const at = cursor === null ? -1 : ids.indexOf(cursor);
  if (key === "j") return { kind: "move", cursor: ids[Math.min(ids.length - 1, at + 1)]! };
  if (key === "k") return { kind: "move", cursor: ids[Math.max(0, at - 1)]! };
  if (at < 0) return { kind: "none" };
  const id = ids[at]!;
  if (key === "Enter") return { kind: "open", id };
  if (key === "e") return { kind: "read", id };
  if (key === "#") return { kind: "clear", id, next: ids[at + 1] ?? ids[at - 1] ?? null };
  return { kind: "none" };
}
