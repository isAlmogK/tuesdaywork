import type { Group, Item } from "@/lib/types";
import type { Section } from "../view/group-by";

// The Timeline's left side (spec "Timeline (Gantt)"): the table's sections, without add or summary rows, and only
// top-level items (as the kanban).

export type TimelineRow =
  | { kind: "group"; key: string; group: Group; count: number; collapsed: boolean; virtual: boolean }
  | { kind: "item"; key: string; item: Item; group: Group };

export const TIMELINE_ROW_HEIGHT: Record<TimelineRow["kind"], number> = { group: 48, item: 40 };

/** Each section's header, then its items unless collapsed. Empty sections from a column are noise, as in the table. */
export function timelineRows(sections: Section[], collapsed: ReadonlySet<string>): TimelineRow[] {
  const rows: TimelineRow[] = [];
  for (const { group, items, virtual } of sections) {
    if (virtual && items.length === 0) continue;
    const isCollapsed = collapsed.has(group.id);
    rows.push({ kind: "group", key: `g:${group.id}`, group, count: items.length, collapsed: isCollapsed, virtual });
    if (isCollapsed) continue;
    for (const item of items) rows.push({ kind: "item", key: `i:${item.id}`, item, group });
  }
  return rows;
}
