export type KeyCommand = "next" | "prev" | "done" | "snooze" | "open" | "new";
const KEYS: Record<string, KeyCommand> = { j: "next", k: "prev", d: "done", s: "snooze", Enter: "open", n: "new", N: "new" };

function typing(target: EventTarget | null): boolean {
  const el = target as { tagName?: string; isContentEditable?: boolean } | null;
  return Boolean(el && (el.isContentEditable || ["INPUT", "TEXTAREA", "SELECT"].includes(el.tagName ?? "")));
}

// Enter on a button or link activates that element, so it must not also open the item.
function activates(target: EventTarget | null): boolean {
  const tag = (target as { tagName?: string } | null)?.tagName;
  return tag === "BUTTON" || tag === "A";
}

// Menus, dialogs and listboxes handle their own keys (Enter on a menu item, typeahead).
const OWNS_KEYS = '[role="menu"],[role="menuitem"],[role="dialog"],[role="listbox"]';
function insideWidget(target: EventTarget | null): boolean {
  const el = target as { closest?(selector: string): unknown } | null;
  return Boolean(typeof el?.closest === "function" && el.closest(OWNS_KEYS));
}

export function keyCommand(e: { key: string; metaKey: boolean; ctrlKey: boolean; altKey: boolean; target: EventTarget | null }): KeyCommand | null {
  if (e.metaKey || e.ctrlKey || e.altKey || typing(e.target) || insideWidget(e.target)) return null;
  if (e.key === "Enter" && activates(e.target)) return null;
  return KEYS[e.key] ?? null;
}

export function moveCursor(ids: string[], current: string | null, dir: 1 | -1): string | null {
  if (ids.length === 0) return null;
  const i = current ? ids.indexOf(current) : -1;
  if (i < 0) return ids[0]!;
  return ids[Math.min(ids.length - 1, Math.max(0, i + dir))]!;
}
