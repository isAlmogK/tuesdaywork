// The last view per user and board, as a query string (codec.ts storedViewSearch). A per-browser convenience only:
// the URL is the real state, so every access is guarded and failures are ignored.

export function viewStorageKey(userId: string, boardId: string): string {
  return `tuesday.view.${userId}.${boardId}`;
}

/** The Calendar's last column and month per user and board (url-state.ts calendarSearch), kept beside the view. */
export function calendarStorageKey(userId: string, boardId: string): string {
  return `tuesday.calendar.${userId}.${boardId}`;
}

/** The Timeline's last column, first day and zoom per user and board (url-state.ts timelineSearch). */
export function timelineStorageKey(userId: string, boardId: string): string {
  return `tuesday.timeline.${userId}.${boardId}`;
}

/** The groups a user collapsed per board (board groups and column sections, whose ids start with "v:"). */
export function collapsedGroupsKey(userId: string, boardId: string): string {
  return `tuesday.collapsed.${userId}.${boardId}`;
}

export function loadCollapsedGroups(storage: Pick<Storage, "getItem"> | null, key: string): Set<string> {
  try {
    const parsed: unknown = JSON.parse(storage?.getItem(key) ?? "[]");
    return new Set(Array.isArray(parsed) ? parsed.filter((id): id is string => typeof id === "string") : []);
  } catch {
    return new Set();
  }
}

export function saveCollapsedGroups(storage: Pick<Storage, "setItem" | "removeItem"> | null, key: string, ids: ReadonlySet<string>): void {
  try {
    if (ids.size > 0) storage?.setItem(key, JSON.stringify([...ids]));
    else storage?.removeItem(key);
  } catch {
    // Private mode or a full quota: groups just start open next time.
  }
}

export function loadStoredView(storage: Pick<Storage, "getItem"> | null, key: string): string | null {
  try {
    return storage?.getItem(key) ?? null;
  } catch {
    return null;
  }
}

export function saveStoredView(storage: Pick<Storage, "setItem" | "removeItem"> | null, key: string, search: string): void {
  try {
    if (search) storage?.setItem(key, search);
    else storage?.removeItem(key);
  } catch {
    // Private mode or a full quota: the URL still holds the view.
  }
}

export function browserStorage(): Storage | null {
  try {
    return typeof window === "undefined" ? null : window.localStorage;
  } catch {
    return null;
  }
}
