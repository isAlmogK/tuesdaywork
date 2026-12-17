/** The attribute on the shortcuts list's own popover (ShortcutsButton): ? inside it closes it again. */
export const SHORTCUTS_POPOVER = "data-shortcuts-popover";

// Dialogs, menus and listboxes (a Select's list) own their keys; the shortcuts list stays out of their way.
const OWNS_KEYS = '[role="dialog"],[role="alertdialog"],[role="menu"],[role="menuitem"],[role="listbox"],[role="option"]';

interface KeyTarget { tagName?: string; isContentEditable?: boolean; closest?(selector: string): unknown }

/** Whether a key press toggles the shortcuts list: a bare ?, not while typing or inside another dialog or menu. */
export function togglesShortcuts(e: { key: string; metaKey: boolean; ctrlKey: boolean; altKey: boolean; target: EventTarget | null }): boolean {
  if (e.key !== "?" || e.metaKey || e.ctrlKey || e.altKey) return false;
  const el = e.target as KeyTarget | null;
  if (!el) return true;
  if (el.isContentEditable || ["INPUT", "TEXTAREA", "SELECT"].includes(el.tagName ?? "")) return false;
  if (typeof el.closest !== "function" || el.closest(`[${SHORTCUTS_POPOVER}]`)) return true;
  return !el.closest(OWNS_KEYS);
}
