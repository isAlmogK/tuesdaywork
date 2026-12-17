import type { Group, Item } from "@/lib/types";
import type { NewItemTarget } from "./new-item";
import type { Section } from "./view/group-by";

export type Row =
  | { kind: "group"; key: string; group: Group; count: number; collapsed: boolean; virtual: boolean }
  | { kind: "item"; key: string; item: Item; group: Group; depth: 0 | 1; subitemCount: number; expanded: boolean }
  | { kind: "subitem-header"; key: string; parentId: string; group: Group }
  | { kind: "add-subitem"; key: string; parentId: string; group: Group }
  | { kind: "add-item"; key: string; group: Group; target: NewItemTarget }
  | { kind: "summary"; key: string; group: Group; items: Item[] };

export type ItemRow = Extract<Row, { kind: "item" }>;

export const ROW_HEIGHT: Record<Row["kind"], number> = {
  group: 48,
  item: 40,
  "subitem-header": 36,
  "add-subitem": 36,
  "add-item": 40,
  summary: 40,
};

export interface RowInput {
  /** In display order, their items already filtered and sorted (view/apply.ts). */
  sections: Section[];
  /** Subitems by parent id, in position order. */
  subitems: ReadonlyMap<string, Item[]>;
  collapsed: ReadonlySet<string>;
  expanded: ReadonlySet<string>;
  /** Where a section's add row puts new items, or null for no add row. Default: board groups only. */
  addTarget?: (section: Section) => NewItemTarget | null;
}

const groupsOnly = (section: Section): NewItemTarget | null => (section.virtual ? null : { groupId: section.group.id });

export function buildRows({ sections, subitems, collapsed, expanded, addTarget = groupsOnly }: RowInput): Row[] {
  const rows: Row[] = [];
  for (const section of sections) {
    const { group, items, virtual } = section;
    const isCollapsed = collapsed.has(group.id);
    rows.push({ kind: "group", key: `g:${group.id}`, group, count: items.length, collapsed: isCollapsed, virtual });
    if (isCollapsed) continue;
    for (const item of items) {
      const subs = subitems.get(item.id) ?? [];
      const isExpanded = expanded.has(item.id);
      rows.push({ kind: "item", key: `i:${item.id}`, item, group, depth: 0, subitemCount: subs.length, expanded: isExpanded });
      if (!isExpanded) continue;
      rows.push({ kind: "subitem-header", key: `sh:${item.id}`, parentId: item.id, group });
      for (const sub of subs) {
        rows.push({ kind: "item", key: `i:${sub.id}`, item: sub, group, depth: 1, subitemCount: 0, expanded: false });
      }
      rows.push({ kind: "add-subitem", key: `as:${item.id}`, parentId: item.id, group });
    }
    // A new item needs a group: sections by date, person or dropdown have no add row (newItemTarget).
    const target = addTarget(section);
    if (target) rows.push({ kind: "add-item", key: `ai:${group.id}`, group, target });
    // An empty group has nothing to summarise; its add row is its last row.
    if (items.length > 0) rows.push({ kind: "summary", key: `sum:${group.id}`, group, items });
  }
  return rows;
}
