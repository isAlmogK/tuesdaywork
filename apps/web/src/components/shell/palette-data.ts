// The ⌘K palette's data, kept apart from React so it can be tested: the sidebar tree as one flat list, ranking,
// the recent list (per team, in localStorage) and which key presses open the palette.
import type { SidebarWorkspace } from "@/lib/types";

/** A window event that opens the palette (the sidebar's Search row sends it). */
export const OPEN_PALETTE = "tuesday:open-palette";

export const PALETTE_KINDS = ["board", "doc", "folder", "workspace", "item"] as const;

export interface PaletteEntry {
  kind: (typeof PALETTE_KINDS)[number];
  id: string;
  title: string;
  href: string;
  /** Where it lives ("Studio / Q1"), or an item's board name. */
  hint: string;
  /** A board's, folder's or workspace's own icon and colour. */
  icon?: string;
  color?: string;
  /** An item's status label. */
  status?: { name: string; color: string } | null;
}

/** Every workspace, folder, board and doc in the sidebar tree, in sidebar order, with its path as the hint. */
export function flattenTree(workspaces: SidebarWorkspace[]): PaletteEntry[] {
  const out: PaletteEntry[] = [];
  for (const ws of workspaces) {
    out.push({ kind: "workspace", id: ws.id, title: ws.name, href: `/workspaces/${ws.id}`, hint: "Workspace", icon: ws.icon, color: ws.color });
    const folders = new Map(ws.folders.map((f) => [f.id, f]));
    // "Studio / Q1 / Ads" for something inside Ads; a missing or looping parent ends the path.
    const where = (folderId: string | null) => {
      const names: string[] = [];
      const seen = new Set<string>();
      for (let f = folderId ? folders.get(folderId) : undefined; f && !seen.has(f.id); f = f.parentId ? folders.get(f.parentId) : undefined) {
        seen.add(f.id);
        names.unshift(f.name);
      }
      return [ws.name, ...names].join(" / ");
    };
    for (const f of ws.folders) out.push({ kind: "folder", id: f.id, title: f.name, href: `/folders/${f.id}`, hint: where(f.parentId), icon: f.icon, color: f.color });
    for (const b of ws.boards) out.push({ kind: "board", id: b.id, title: b.name, href: `/boards/${b.id}`, hint: where(b.folderId), icon: b.icon, color: b.color });
    for (const d of ws.docs) out.push({ kind: "doc", id: d.id, title: d.title || "Untitled", href: `/docs/${d.id}`, hint: where(d.folderId) });
  }
  return out;
}

const norm = (s: string) => s.trim().toLowerCase();

/**
 * The entries whose title matches the query: titles that start with it first, then a word that starts with it, then
 * any match, then (with `words`) entries matched only by their extra words. Ties keep the given order.
 */
export function rank<T extends { title: string }>(entries: T[], query: string, max = 6, words?: (entry: T) => string): T[] {
  const q = norm(query);
  if (!q) return [];
  const tier = (entry: T): number => {
    const title = entry.title.toLowerCase();
    if (title.startsWith(q)) return 0;
    if (title.split(/[\s\-_/.,:()]+/).some((w) => w.startsWith(q))) return 1;
    if (title.includes(q)) return 2;
    if (words && words(entry).toLowerCase().includes(q)) return 3;
    return -1;
  };
  return entries
    .map((entry, i) => ({ entry, i, t: tier(entry) }))
    .filter((x) => x.t >= 0)
    .sort((a, b) => a.t - b.t || a.i - b.i)
    .slice(0, max)
    .map((x) => x.entry);
}

const RECENT_MAX = 5;

/** The list with `entry` first, without another copy of it (same kind and id), five at most. */
export function addRecent(list: PaletteEntry[], entry: PaletteEntry): PaletteEntry[] {
  return [entry, ...list.filter((x) => x.kind !== entry.kind || x.id !== entry.id)].slice(0, RECENT_MAX);
}

/** Recent entries as the tree has them now: renamed ones take their new name, ones gone from the tree drop out.
 *  Items aren't in the tree, so they stay as saved (opening a deleted one shows the board without a panel). */
export function freshRecent(list: PaletteEntry[], tree: PaletteEntry[]): PaletteEntry[] {
  const byKey = new Map(tree.map((x) => [`${x.kind}:${x.id}`, x]));
  return list.flatMap((x) => (x.kind === "item" ? [x] : byKey.get(`${x.kind}:${x.id}`) ?? []));
}

interface RecentStorage { getItem(key: string): string | null; setItem(key: string, value: string): void }

const recentKey = (teamId: string) => `tuesday:recent:${teamId}`;

function isEntry(x: unknown): x is PaletteEntry {
  if (!x || typeof x !== "object") return false;
  const e = x as Record<string, unknown>;
  return (PALETTE_KINDS as readonly unknown[]).includes(e.kind) &&
    typeof e.id === "string" && typeof e.title === "string" && typeof e.href === "string" && e.href.startsWith("/") && !e.href.startsWith("//") &&
    typeof e.hint === "string";
}

/** The team's recent list; empty when storage is missing, blocked or holds something else. */
export function loadRecent(storage: RecentStorage | null | undefined, teamId: string): PaletteEntry[] {
  try {
    const raw = storage?.getItem(recentKey(teamId));
    const parsed: unknown = raw ? JSON.parse(raw) : [];
    return Array.isArray(parsed) ? parsed.filter(isEntry).slice(0, RECENT_MAX) : [];
  } catch {
    return [];
  }
}

/** Saves the team's recent list; a full or blocked storage is ignored. */
export function saveRecent(storage: RecentStorage | null | undefined, teamId: string, list: PaletteEntry[]): void {
  try {
    storage?.setItem(recentKey(teamId), JSON.stringify(list.slice(0, RECENT_MAX)));
  } catch {
    // Recents are a convenience: nothing to tell the user.
  }
}

/** Puts an entry at the top of the team's saved list. An item is saved without its status, which would go stale. */
export function rememberRecent(storage: RecentStorage | null | undefined, teamId: string, entry: PaletteEntry): void {
  const { status: _status, ...rest } = entry;
  saveRecent(storage, teamId, addRecent(loadRecent(storage, teamId), entry.kind === "item" ? rest : entry));
}

/** The browser's localStorage, or null where reading it throws (blocked site data). */
export function browserStorage(): RecentStorage | null {
  try {
    return typeof window === "undefined" ? null : window.localStorage;
  } catch {
    return null;
  }
}

// Menus, dialogs and listboxes own their keys; a bare / there isn't ours.
const OWNS_KEYS = '[role="dialog"],[role="alertdialog"],[role="menu"],[role="menuitem"],[role="listbox"],[role="option"]';

interface KeyTarget { tagName?: string; isContentEditable?: boolean; closest?(selector: string): unknown }

/** "toggle" for ⌘K or Ctrl+K (anywhere, typing included), "open" for a bare / outside text fields, menus and dialogs. */
export function opensPalette(e: { key: string; metaKey: boolean; ctrlKey: boolean; altKey: boolean; shiftKey: boolean; target: EventTarget | null }): "toggle" | "open" | null {
  if (e.key.toLowerCase() === "k" && (e.metaKey || e.ctrlKey) && !e.altKey && !e.shiftKey) return "toggle";
  if (e.key !== "/" || e.metaKey || e.ctrlKey || e.altKey) return null;
  const el = e.target as KeyTarget | null;
  if (!el) return "open";
  if (el.isContentEditable || ["INPUT", "TEXTAREA", "SELECT"].includes(el.tagName ?? "")) return null;
  if (typeof el.closest === "function" && el.closest(OWNS_KEYS)) return null;
  return "open";
}
