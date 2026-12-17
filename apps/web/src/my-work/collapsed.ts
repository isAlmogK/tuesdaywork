// Which My Work sections a user collapsed, per browser. A convenience only, so every access is guarded.

export const collapsedKey = (userId: string) => `tuesday:my-work:collapsed:${userId}`;

export function loadCollapsed(storage: Pick<Storage, "getItem"> | null, userId: string): Set<string> {
  try {
    const parsed: unknown = JSON.parse(storage?.getItem(collapsedKey(userId)) ?? "[]");
    return new Set(Array.isArray(parsed) ? parsed.filter((k): k is string => typeof k === "string") : []);
  } catch {
    return new Set();
  }
}

export function saveCollapsed(storage: Pick<Storage, "setItem"> | null, userId: string, collapsed: ReadonlySet<string>): void {
  try {
    storage?.setItem(collapsedKey(userId), JSON.stringify([...collapsed]));
  } catch {
    // Private mode or a full quota: sections just start expanded next time.
  }
}

/** The Boards tab's "Hidden from your My Work" list. */
export const HIDDEN_BOARDS_KEY = "boards:hidden";

/** Sections that start collapsed; saved keys flip a section from its default. */
const COLLAPSED_BY_DEFAULT = new Set(["hold", HIDDEN_BOARDS_KEY]);

export function isCollapsed(saved: ReadonlySet<string>, key: string): boolean {
  return saved.has(key) !== COLLAPSED_BY_DEFAULT.has(key);
}

/** The saved set after the user toggles a section. */
export function toggleCollapsed(saved: ReadonlySet<string>, key: string): Set<string> {
  const next = new Set(saved);
  if (!next.delete(key)) next.add(key);
  return next;
}
