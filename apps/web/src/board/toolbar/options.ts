import type { Column } from "@/lib/types";
import { groupByParam } from "../view/codec";
import { dateColumns, groupByColumns } from "../view/group-by";
import type { GroupBy, SortRule } from "../view/types";

export interface GroupByOption { key: string; label: string; groupBy: GroupBy }

/** key is the URL form (codec.ts groupByParam), so the current choice is easy to find. */
export function groupByOptions(columns: Column[]): GroupByOption[] {
  const options: GroupByOption[] = [{ key: "groups", label: "Board groups", groupBy: { kind: "groups" } }];
  for (const c of groupByColumns(columns)) options.push({ key: `col.${c.id}`, label: c.title, groupBy: { kind: "column", columnId: c.id } });
  for (const c of dateColumns(columns)) {
    for (const bucket of ["week", "month"] as const) {
      options.push({ key: `date.${c.id}.${bucket}`, label: `${c.title} by ${bucket}`, groupBy: { kind: "date", columnId: c.id, bucket } });
    }
  }
  return options;
}

export function groupByLabel(groupBy: GroupBy, columns: Column[]): string {
  const key = groupByParam(groupBy);
  return groupByOptions(columns).find((o) => o.key === key)?.label ?? "Board groups";
}

export interface SortField { id: string; title: string }

export function sortFields(columns: Column[]): SortField[] {
  return [{ id: "name", title: "Name" }, ...columns.map((c) => ({ id: c.id, title: c.title }))];
}

/** A new sort on the first field that isn't sorted yet; null when every field is used. */
export function nextSortRule(sorts: SortRule[], columns: Column[]): SortRule | null {
  const used = new Set(sorts.map((s) => s.columnId));
  const field = sortFields(columns).find((f) => !used.has(f.id));
  return field ? { columnId: field.id, dir: "asc" } : null;
}
