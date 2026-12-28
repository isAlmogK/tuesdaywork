import { formatDay } from "@/columns/date/value";
import { displayName } from "@/columns/people/value";
import { readLabels } from "@/columns/shared/labels";
import { formatMonth, weekStart } from "@/lib/days";
import type { Column, Group, Item, Member } from "@/lib/types";
import type { DateBucket, GroupBy } from "./types";

/**
 * One block of table rows or one kanban lane. `virtual` sections come from a column and are not board groups.
 * value: the group id (board groups), the label id (status, priority), the sorted ids (dropdown, people), the bucket
 * key (dates), or null for the "No <column>" section.
 */
export interface Section { group: Group; items: Item[]; virtual: boolean; value: unknown }

interface BoardShape { id: string; groups: Group[] }

const LABEL_TYPES = new Set(["status", "priority"]);
const COLUMN_TYPES = new Set(["status", "priority", "dropdown", "people"]);
const byPosition = (a: { position: number }, b: { position: number }) => a.position - b.position;

function push<T>(map: Map<string, T[]>, key: string, value: T) {
  const list = map.get(key);
  if (list) list.push(value);
  else map.set(key, [value]);
}

/** Top-level items in board order: group position, then item position. */
export function orderedTopItems(items: Item[], groups: Group[]): Item[] {
  const groupPosition = new Map(groups.map((g) => [g.id, g.position]));
  return items
    .filter((i) => !i.parentId)
    .sort((a, b) => (groupPosition.get(a.groupId) ?? 0) - (groupPosition.get(b.groupId) ?? 0) || a.position - b.position);
}

export function groupByColumns(columns: Column[]): Column[] {
  return columns.filter((c) => COLUMN_TYPES.has(c.type));
}

export function dateColumns(columns: Column[]): Column[] {
  return columns.filter((c) => c.type === "date");
}

/** The view's group-by while it still fits a column on the board, else the fallback. */
export function resolveGroupBy(groupBy: GroupBy | null, columns: Column[], fallback: GroupBy): GroupBy {
  if (!groupBy) return fallback;
  if (groupBy.kind === "groups") return groupBy;
  const column = columns.find((c) => c.id === groupBy.columnId);
  if (groupBy.kind === "column" && column && COLUMN_TYPES.has(column.type)) return groupBy;
  if (groupBy.kind === "date" && column?.type === "date") return groupBy;
  return fallback;
}

/** The kanban's lanes by default: the first status column (as in Plan 2b), else the board's groups. */
export function defaultKanbanGroupBy(columns: Column[]): GroupBy {
  const first = columns.find((c) => c.type === "status");
  return first ? { kind: "column", columnId: first.id } : { kind: "groups" };
}

/** Moving items between sections is allowed only for board groups and status-like columns. */
export function canMoveItems(groupBy: GroupBy, columns: Column[]): boolean {
  if (groupBy.kind === "groups") return true;
  if (groupBy.kind !== "column") return false;
  const column = columns.find((c) => c.id === groupBy.columnId);
  return column !== undefined && LABEL_TYPES.has(column.type);
}

export type MoveTarget = { kind: "group"; groupId: string } | { kind: "value"; columnId: string; value: string | null };

/** What dropping an item on a section changes, or null when it may not move there. */
export function moveTarget(groupBy: GroupBy, section: Section, columns: Column[]): MoveTarget | null {
  if (groupBy.kind === "groups") return { kind: "group", groupId: section.group.id };
  if (groupBy.kind !== "column" || !canMoveItems(groupBy, columns)) return null;
  return { kind: "value", columnId: groupBy.columnId, value: typeof section.value === "string" ? section.value : null };
}

function virtualGroup(boardId: string, column: Column, key: string, name: string, color: string, position: number): Group {
  return { id: `v:${column.id}:${key}`, boardId, name, color, position };
}

/** Sentence case after "No": "Status" becomes "status", but an acronym such as "API key" stays as it is. */
export function lowerFirst(title: string): string {
  return /^[A-Z][a-z]/.test(title) ? title[0]!.toLowerCase() + title.slice(1) : title;
}

function emptySection(boardId: string, column: Column, position: number, items: Item[]): Section {
  return { group: virtualGroup(boardId, column, "none", `No ${lowerFirst(column.title)}`, "gray", position), items, virtual: true, value: null };
}

function boardSections(items: Item[], board: BoardShape): Section[] {
  const byGroup = new Map<string, Item[]>();
  for (const item of items) push(byGroup, item.groupId, item);
  return [...board.groups].sort(byPosition).map((group) => ({ group, items: byGroup.get(group.id) ?? [], virtual: false, value: group.id }));
}

function labelSections(items: Item[], boardId: string, column: Column): Section[] {
  const labels = readLabels(column.settings);
  const known = new Set(labels.map((l) => l.id));
  const byLabel = new Map<string, Item[]>();
  const none: Item[] = [];
  for (const item of items) {
    const value = item.values[column.id];
    if (typeof value === "string" && known.has(value)) push(byLabel, value, item);
    else none.push(item);
  }
  return [
    ...labels.map((label, i) => ({
      group: virtualGroup(boardId, column, label.id, label.name, label.color, i), items: byLabel.get(label.id) ?? [], virtual: true, value: label.id,
    })),
    emptySection(boardId, column, labels.length, none),
  ];
}

/** Dropdown and people: one section per combination of values ("Ana, Ben"), sorted by name. */
function setSections(items: Item[], boardId: string, column: Column, members: Member[]): Section[] {
  const people = column.type === "people";
  const options = people ? [] : readLabels(column.settings, "options");
  const order = people ? members.map((m) => m.userId) : options.map((o) => o.id);
  const rank = new Map(order.map((id, i) => [id, i]));
  const nameOf = (id: string) => (people ? displayName(members[rank.get(id)!]!) : options[rank.get(id)!]!.name);
  const buckets = new Map<string, { ids: string[]; items: Item[] }>();
  const none: Item[] = [];
  for (const item of items) {
    const raw = item.values[column.id];
    const ids = (Array.isArray(raw) ? raw : [])
      .filter((id): id is string => typeof id === "string" && rank.has(id))
      .sort((a, b) => rank.get(a)! - rank.get(b)!);
    if (ids.length === 0) {
      none.push(item);
      continue;
    }
    const key = ids.join(",");
    const bucket = buckets.get(key);
    if (bucket) bucket.items.push(item);
    else buckets.set(key, { ids, items: [item] });
  }
  const named = [...buckets.entries()]
    .map(([key, b]) => ({ key, ...b, name: b.ids.map(nameOf).join(", ") }))
    .sort((a, b) => a.name.localeCompare(b.name));
  return [
    ...named.map((b, i) => ({
      group: virtualGroup(boardId, column, b.key, b.name, people ? "blue" : options[rank.get(b.ids[0]!)!]!.color, i),
      items: b.items, virtual: true, value: b.ids,
    })),
    emptySection(boardId, column, named.length, none),
  ];
}

function dateSections(items: Item[], boardId: string, column: Column, bucket: DateBucket, today: Date): Section[] {
  const buckets = new Map<string, Item[]>();
  const none: Item[] = [];
  for (const item of items) {
    const day = (item.values[column.id] as { date?: unknown } | undefined)?.date;
    if (typeof day !== "string") none.push(item);
    else push(buckets, bucket === "week" ? weekStart(day) : day.slice(0, 7), item);
  }
  const keys = [...buckets.keys()].sort();
  return [
    ...keys.map((key, i) => ({
      group: virtualGroup(boardId, column, key, bucket === "week" ? `Week of ${formatDay(key, today)}` : formatMonth(key), "blue", i),
      items: buckets.get(key)!, virtual: true, value: key,
    })),
    emptySection(boardId, column, keys.length, none),
  ];
}

/** A place a move menu offers: a section on screen, and what moving there changes. */
export interface MoveOption { id: string; name: string; color: string; target: MoveTarget }

/**
 * What "Move to" offers: the sections the view shows, so a move always lands where the person can see it. Grouped by a
 * column items can't move between (people, dropdown, dates) there are none.
 */
export function moveOptions(groupBy: GroupBy, board: BoardShape, columns: Column[]): MoveOption[] {
  if (!canMoveItems(groupBy, columns)) return [];
  const column = groupBy.kind === "column" ? columns.find((c) => c.id === groupBy.columnId) : undefined;
  const sections = column ? labelSections([], board.id, column) : boardSections([], board);
  return sections.flatMap((section) => {
    const target = moveTarget(groupBy, section, columns);
    return target ? [{ id: section.group.id, name: section.group.name, color: section.group.color, target }] : [];
  });
}

/** Whether the item is already there. A label that no longer exists counts as none, as its section shows it. */
export function isAtTarget(item: Item, target: MoveTarget, columns: Column[]): boolean {
  if (target.kind === "group") return item.groupId === target.groupId;
  const value = item.values[target.columnId];
  const known = readLabels(columns.find((c) => c.id === target.columnId)?.settings ?? {}).some((l) => l.id === value);
  return (known ? value : null) === target.value;
}

export interface SectionInput {
  groupBy: GroupBy;
  /** Top-level items, already filtered and in display order. */
  items: Item[];
  board: BoardShape;
  columns: Column[];
  members: Member[];
  today?: Date;
}

export function buildSections({ groupBy, items, board, columns, members, today = new Date() }: SectionInput): Section[] {
  if (groupBy.kind === "groups") return boardSections(items, board);
  const column = columns.find((c) => c.id === groupBy.columnId);
  if (!column) return boardSections(items, board);
  if (groupBy.kind === "date") return dateSections(items, board.id, column, groupBy.bucket, today);
  if (LABEL_TYPES.has(column.type)) return labelSections(items, board.id, column);
  return setSections(items, board.id, column, members);
}
