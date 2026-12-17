import type { SortKey } from "@/columns/shared/compare";
import { isItemDone } from "@/columns/shared/done";
import { toIsoDay } from "@/lib/days";
import type { Column, Group, Item, Member } from "@/lib/types";
import { makeMultiComparator } from "../sort";
import { matchesFilters, matchesPeople, type FilterContext } from "./filter";
import { buildSections, orderedTopItems, type Section } from "./group-by";
import { matchesSearch } from "./search";
import type { GroupBy, ViewState } from "./types";

export interface ViewInput {
  view: ViewState;
  /** Already resolved: the table and the kanban have different defaults (see group-by.ts). */
  groupBy: GroupBy;
  board: { id: string; groups: Group[] };
  /** Every item on the board, subitems included. */
  items: Item[];
  itemColumns: Column[];
  members: Member[];
  me: string;
  today: Date;
  /** Formula and Rollup values, for filters (columns/shared/computed.ts). */
  computed?: FilterContext["computed"];
  /** The column registry's sort key for a value (null when the column is gone). */
  sortKey(columnId: string, item: Item): SortKey;
}

/** items: the visible top-level items in the view's order, before sections (the Calendar places them by date). */
export interface ViewResult { sections: Section[]; subitems: ReadonlyMap<string, Item[]>; items: Item[] }

export function subitemsByParent(items: Item[]): Map<string, Item[]> {
  const map = new Map<string, Item[]>();
  for (const item of items) {
    if (!item.parentId) continue;
    const list = map.get(item.parentId);
    if (list) list.push(item);
    else map.set(item.parentId, [item]);
  }
  for (const list of map.values()) list.sort((a, b) => a.position - b.position);
  return map;
}

/** Search → person → filters (top-level items), then sort, then sections. Runs on every render: keep it cheap. */
export function applyView(input: ViewInput): ViewResult {
  const subitems = subitemsByParent(input.items);
  const { search, people, filters, sorts } = input.view;
  const ctx: FilterContext = { columns: input.itemColumns, today: toIsoDay(input.today), isDone: (item) => isItemDone(item, input.itemColumns), computed: input.computed };
  const visible = orderedTopItems(input.items, input.board.groups).filter(
    (item) =>
      matchesSearch(item, subitems.get(item.id) ?? [], search) &&
      matchesPeople(item, people, input.me, input.itemColumns) &&
      matchesFilters(item, filters, ctx),
  );
  const ordered = sorts.length
    ? [...visible].sort(makeMultiComparator(sorts.map((s) => ({
      dir: s.dir,
      keyOf: (item: Item) => (s.columnId === "name" ? item.name.toLowerCase() : input.sortKey(s.columnId, item)),
    }))))
    : visible;
  const sections = buildSections({ groupBy: input.groupBy, items: ordered, board: input.board, columns: input.itemColumns, members: input.members, today: input.today });
  return { sections, subitems, items: ordered };
}
