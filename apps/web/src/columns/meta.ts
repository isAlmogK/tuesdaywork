import type { ColumnType } from "@tuesday/core";

export interface ColumnMeta { label: string; width: number; readOnly: boolean }

// Order follows the spec's column groups and is the order of the "add column" menu.
export const COLUMN_META: Record<ColumnType, ColumnMeta> = {
  status: { label: "Status", width: 140, readOnly: false },
  priority: { label: "Priority", width: 120, readOnly: false },
  dropdown: { label: "Dropdown", width: 180, readOnly: false },
  tags: { label: "Tags", width: 180, readOnly: false },
  text: { label: "Text", width: 200, readOnly: false },
  long_text: { label: "Long text", width: 240, readOnly: false },
  link: { label: "Link", width: 180, readOnly: false },
  email: { label: "Email", width: 200, readOnly: false },
  phone: { label: "Phone", width: 150, readOnly: false },
  numbers: { label: "Numbers", width: 120, readOnly: false },
  rating: { label: "Rating", width: 120, readOnly: false },
  progress: { label: "Progress", width: 150, readOnly: true },
  rollup: { label: "Rollup", width: 150, readOnly: true },
  formula: { label: "Formula", width: 150, readOnly: true },
  date: { label: "Date", width: 140, readOnly: false },
  timeline: { label: "Timeline", width: 180, readOnly: false },
  people: { label: "People", width: 130, readOnly: false },
  checkbox: { label: "Checkbox", width: 100, readOnly: false },
  item_id: { label: "Item ID", width: 120, readOnly: true },
  created: { label: "Created", width: 190, readOnly: true },
  last_updated: { label: "Last updated", width: 170, readOnly: true },
  files: { label: "Files", width: 180, readOnly: false },
  doc: { label: "Doc", width: 200, readOnly: false },
  location: { label: "Location", width: 220, readOnly: false },
  goal: { label: "Goal", width: 260, readOnly: false },
};

export const COLUMN_TYPE_ORDER = Object.keys(COLUMN_META) as ColumnType[];

export function isKnownColumnType(type: string): type is ColumnType {
  return Object.hasOwn(COLUMN_META, type);
}

export function columnWidth(type: string): number {
  return isKnownColumnType(type) ? COLUMN_META[type].width : 140;
}

/** Computed types, and columns imported from another tool as read-only (settings.readOnly), can't be edited. */
export function isReadOnlyColumn(column: { type: string; settings: Record<string, unknown> }): boolean {
  return (isKnownColumnType(column.type) && COLUMN_META[column.type].readOnly) || column.settings.readOnly === true;
}
