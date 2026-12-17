import type { MyWorkBoard } from "./board-picker";
import { byDateThenPriority } from "./row-order";
import { ALL_TEAMS } from "./team-filter";
import type { GroupBy, MyWork, MyWorkItem } from "./types";

export interface ItemGroup {
  key: string; label: string; items: MyWorkItem[];
  /** Shown even when empty (Today), with this line. */
  always?: boolean; empty?: string;
  /** Listed above Focus and always expanded (Overdue, by date). */
  aboveFocus?: boolean;
}

/** On hold has one key in every grouping, so collapsing it sticks when the grouping changes. */
export const HOLD_KEY = "hold";

// Date sections take label colours, as monday does (overdue red, today green). Other groupings have none.
const BUCKET_COLOR: Record<string, string> = {
  overdue: "red", today: "green", this_week: "blue", next_week: "purple", later: "orange", no_date: "gray",
};

/** The label colour of a section, from its key ("date:<bucket>"), or undefined for a neutral bar. */
export function sectionColor(sectionKey: string): string | undefined {
  if (!sectionKey.startsWith("date:")) return undefined;
  return BUCKET_COLOR[sectionKey.slice("date:".length)] ?? "gray";
}

const WEEKDAY = new Intl.DateTimeFormat("en-US", { weekday: "short", timeZone: "UTC" });
const dayLabel = (iso: string, today: string, tomorrow: string) => {
  if (iso === today) return "Today";
  if (iso === tomorrow) return "Tomorrow";
  return `${WEEKDAY.format(new Date(`${iso}T00:00:00Z`))} ${Number(iso.slice(8, 10))}`;
};

/** A section's rows by date, then priority, then name. The teams' lists merge by score, so a section that mixes teams
 *  needs its own order to match the dates its rows show. */
const ordered = (items: MyWorkItem[]) => [...items].sort(byDateThenPriority);

function byKey(items: MyWorkItem[], key: (i: MyWorkItem) => string, label: (k: string, i: MyWorkItem) => string, order: (a: string, b: string) => number) {
  const map = new Map<string, ItemGroup>();
  for (const it of items) {
    const k = key(it);
    const g = map.get(k) ?? { key: k, label: label(k, it), items: [] };
    g.items.push(it);
    map.set(k, g);
  }
  return [...map.values()].map((g) => ({ ...g, items: ordered(g.items) })).sort((a, b) => order(a.key, b.key));
}

/** The sections of My Work. By date: Overdue (above Focus, when it has items), Today (always shown), the other date
 *  buckets, On hold, then Without a date. Other groupings end with On hold. On hold shows only when it has items, and
 *  on-hold items are listed only there. By date, the buckets in keep (they have calendar events) show even when empty. */
export function groupItems(work: MyWork, by: GroupBy, keep: ReadonlySet<string> = new Set()): ItemGroup[] {
  const byId = new Map(work.items.map((i) => [i.id, i]));
  const hold = { key: HOLD_KEY, label: "On hold", items: ordered(work.onHold.map((id) => byId.get(id)!).filter(Boolean)) };
  const groups = openGroups(work, by, byId, new Set(work.onHold), keep);
  if (!hold.items.length) return groups;
  const at = by === "date" ? groups.findIndex((g) => g.key === "no_date") : -1;
  return at < 0 ? [...groups, hold] : [...groups.slice(0, at), hold, ...groups.slice(at)];
}

function openGroups(work: MyWork, by: GroupBy, byId: Map<string, MyWorkItem>, held: ReadonlySet<string>, keep: ReadonlySet<string>): ItemGroup[] {
  if (by === "date") {
    const today = work.buckets.find((b) => b.key === "today") ?? { key: "today", label: "Today", itemIds: [] };
    const toGroup = (b: { key: string; label: string; itemIds: string[] }) =>
      ({ key: b.key, label: b.label, items: ordered(b.itemIds.map((id) => byId.get(id)!).filter(Boolean)) });
    const overdue = work.buckets.filter((b) => b.key === "overdue").map(toGroup).filter((g) => g.items.length > 0);
    return [
      ...overdue.map((g) => ({ ...g, aboveFocus: true })),
      { ...toGroup(today), always: true, empty: "Nothing else due today." },
      ...work.buckets.filter((b) => b.key !== "today" && b.key !== "overdue").map(toGroup)
        .flatMap((g) => (keep.has(g.key) ? [{ ...g, always: true }] : g.items.length > 0 ? [g] : [])),
    ];
  }
  const items = work.items.filter((i) => !held.has(i.id));
  if (by === "team") return byKey(items, (i) => i.teamId, (_k, i) => i.teamName, (a, b) =>
    work.teams.findIndex((t) => t.id === a) - work.teams.findIndex((t) => t.id === b));
  if (by === "priority") return byKey(items, (i) => (i.priorityRank === null ? "none" : String(i.priorityRank)),
    (k) => (k === "none" ? "No priority" : `Priority ${k}`), (a, b) => (a === "none" ? 1 : b === "none" ? -1 : Number(a) - Number(b)));
  return byKey(items, (i) => (i.statusColumnId ? String(i.values[i.statusColumnId] ?? "none") : "none"),
    (k, i) => statusName(work, i, k), (a, b) => (a === "none" ? 1 : b === "none" ? -1 : a.localeCompare(b)));
}

function statusName(work: MyWork, item: MyWorkItem, labelId: string): string {
  if (labelId === "none") return "No status";
  const col = work.boards.find((b) => b.id === item.boardId)?.columns.find((c) => c.id === item.statusColumnId);
  const labels = (col?.settings.labels as { id: string; name: string }[] | undefined) ?? [];
  return labels.find((l) => l.id === labelId)?.name ?? "Other status";
}

export interface BoardSection extends ItemGroup { board: MyWorkBoard }

/** The Boards tab: one section per board with open items (On hold left out), in the boards' (sidebar) order. A board
 *  the list doesn't have (its workspace didn't load) comes last, named from its items. */
export function boardSections(work: MyWork, boards: MyWorkBoard[]): BoardSection[] {
  const held = new Set(work.onHold);
  const byBoard = new Map<string, MyWorkItem[]>();
  for (const i of work.items) {
    if (held.has(i.id)) continue;
    const list = byBoard.get(i.boardId) ?? [];
    list.push(i);
    byBoard.set(i.boardId, list);
  }
  const known = boards.filter((b) => byBoard.has(b.id));
  const knownIds = new Set(known.map((b) => b.id));
  const unknown = [...byBoard.entries()].filter(([id]) => !knownIds.has(id)).map(([id, items]): MyWorkBoard => ({
    id, name: items[0]!.boardName, workspaceName: "", teamId: items[0]!.teamId, teamName: items[0]!.teamName,
    hidden: false, color: "gray", icon: "",
  }));
  return [...known, ...unknown].map((board) => ({ key: `board:${board.id}`, label: board.name, items: byBoard.get(board.id)!, board }));
}

/** Boards you hid from your My Work, for the Boards tab's hidden list, in the team filter. */
export function hiddenBoards(boards: MyWorkBoard[], teamFilter: string): MyWorkBoard[] {
  return boards.filter((b) => b.hidden && (teamFilter === ALL_TEAMS || b.teamId === teamFilter));
}

export function upcomingGroups(work: MyWork): ItemGroup[] {
  const byId = new Map(work.items.map((i) => [i.id, i]));
  const tomorrow = work.upcoming[1]?.day ?? "";
  return [
    ...work.upcoming.map((d) => ({ key: d.day, label: dayLabel(d.day, work.today, tomorrow), items: ordered(d.itemIds.map((id) => byId.get(id)!).filter(Boolean)) })),
    { key: "later", label: "Later", items: ordered(work.later.map((id) => byId.get(id)!).filter(Boolean)) },
  ];
}

/** The sections without the items already listed in Focus, so an item shows once; sections left empty go, except
 *  the ones always shown. */
export function withoutFocus(groups: ItemGroup[], focusIds: ReadonlySet<string>): ItemGroup[] {
  return groups.map((g) => ({ ...g, items: g.items.filter((i) => !focusIds.has(i.id)) })).filter((g) => g.always || g.items.length > 0);
}

/** The My Work tab's sections around Focus (those with aboveFocus go above it). Keys carry the grouping, so a collapsed "none" priority doesn't also
 *  collapse "none" status; On hold keeps one key. */
export function mineSections(work: MyWork, by: GroupBy, focusIds: ReadonlySet<string>, keep?: ReadonlySet<string>): ItemGroup[] {
  return withoutFocus(groupItems(work, by, keep), focusIds).map((g) => (g.key === HOLD_KEY ? g : { ...g, key: `${by}:${g.key}` }));
}

/** One row on screen. Rows are keyed by section and item: on Upcoming, or by date, an item could sit in two sections. */
export interface RowRef { key: string; itemId: string }

/** The rows in visual order: sections in order, collapsed sections skipped. Section keys must be unique. */
export function rowOrder(sections: ItemGroup[], collapsed: ReadonlySet<string>): RowRef[] {
  return sections.filter((s) => !collapsed.has(s.key)).flatMap((s) => s.items.map((i) => ({ key: `${s.key}/${i.id}`, itemId: i.id })));
}

/** Where the highlight goes when a row's item is done: the next row of another item, or the previous one. */
export function cursorAfterDone(rows: RowRef[], rowKey: string): string | null {
  const at = rows.findIndex((r) => r.key === rowKey);
  const itemId = rows[at]?.itemId;
  const other = (r: RowRef) => r.itemId !== itemId;
  return rows.slice(at + 1).find(other)?.key ?? rows.slice(0, Math.max(at, 0)).reverse().find(other)?.key ?? null;
}
