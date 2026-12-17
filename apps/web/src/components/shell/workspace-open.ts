// Which workspaces are closed in the sidebar, kept in a cookie so the app layout paints them right the first time.
// Workspaces start open, so only closed ones are listed. No imports: the server layout and the client sidebar use it.

export const WORKSPACES_CLOSED_COOKIE = "tuesday_workspaces_closed";
// About 37 bytes an id, so 100 stays under the browser's 4 KB a cookie.
const MAX = 100;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** Workspace ids joined by "." (a comma isn't allowed in a cookie value); anything that isn't a UUID is dropped. */
export function parseClosedCookie(value: string | undefined): Set<string> {
  return new Set((value ?? "").split(".").filter((id) => UUID.test(id)));
}

/** The cookie for `closed`, keeping only ids in `existingIds` (deleted workspaces drop out), at most 100. */
export function closedCookie(closed: Iterable<string>, existingIds: Iterable<string>): string {
  const exists = new Set(existingIds);
  const ids = [...new Set(closed)].filter((id) => exists.has(id)).slice(0, MAX);
  return `${WORKSPACES_CLOSED_COOKIE}=${ids.join(".")}; path=/; max-age=31536000; samesite=lax`;
}


/** The workspace to open after the page moves from `previous` to `current` (the workspaces holding them): the new
 *  page's workspace when it is closed. A page load passes the same id twice, so a refresh keeps closed ones closed. */
export function openOnNavigation(previous: string | undefined, current: string | undefined, closed: Set<string>): string | null {
  return current && current !== previous && closed.has(current) ? current : null;
}
