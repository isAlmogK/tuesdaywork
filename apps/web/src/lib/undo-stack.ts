/**
 * One undoable change. `undo` resolves to how it went: a `Result` with `ok: false` failed (its message is shown),
 * `false` failed and already said so, anything else worked.
 */
export interface UndoEntry { label: string; undo: () => void | Promise<unknown> }

/** How many changes ⌘Z can step back through. */
export const UNDO_LIMIT = 20;

let entries: UndoEntry[] = [];

/** This tab's undoable changes, newest last. In memory only: a reload or a team switch (a full load) empties it. */
export const undoStack = {
  push(entry: UndoEntry) { entries = [...entries, entry].slice(-UNDO_LIMIT); },
  pop(): UndoEntry | undefined { const last = entries.at(-1); entries = entries.slice(0, -1); return last; },
  /** Removes an entry that was undone another way (its toast's Undo button). */
  drop(entry: UndoEntry) { entries = entries.filter((e) => e !== entry); },
  clear() { entries = []; },
  size: () => entries.length,
};

/** ⌘Z or Ctrl+Z, outside a text field (those keep the browser's own undo). */
export function isUndoKey(e: { key: string; metaKey: boolean; ctrlKey: boolean; shiftKey: boolean; altKey: boolean; target: EventTarget | null }): boolean {
  if (e.key.toLowerCase() !== "z" || !(e.metaKey || e.ctrlKey) || e.shiftKey || e.altKey) return false;
  const el = e.target as { tagName?: string; isContentEditable?: boolean; closest?(selector: string): unknown } | null;
  if (!el) return true;
  // A confirm dialog is asking a question: ⌘Z must not change something behind it.
  if (typeof el.closest === "function" && el.closest('[role="alertdialog"]')) return false;
  return !(el.isContentEditable || ["INPUT", "TEXTAREA", "SELECT"].includes(el.tagName ?? ""));
}

/** Reads what an entry's `undo` resolved to (see UndoEntry): `message` is set when the failure is still to be shown. */
export function undoOutcome(value: unknown): { ok: true } | { ok: false; message?: string } {
  if (value === false) return { ok: false };
  if (value && typeof value === "object" && (value as { ok?: unknown }).ok === false) {
    const { message } = value as { message?: unknown };
    return { ok: false, message: typeof message === "string" ? message : "That didn't work" };
  }
  return { ok: true };
}
