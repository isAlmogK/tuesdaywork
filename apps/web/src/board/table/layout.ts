import { columnWidth } from "@/columns/meta";

/** The name column: the drag handle's slot, the row checkbox, the subitems toggle, the name, its update bubble and ⋯. */
export const NAME_WIDTH = 360;
export const ADD_COLUMN_WIDTH = 48;
export const HEADER_HEIGHT = 40;
export const SUBITEM_INDENT = 40;
/** The sticky first column's edge shadow, shown only while the table is scrolled sideways (BoardTable sets data-scrolled-x). */
export const STICKY_EDGE = "group-data-[scrolled-x]/grid:shadow-[4px_0_6px_-4px_var(--shadow-edge)]";
// Same limits as core's settings.width.
export const MIN_COLUMN_WIDTH = 80;
export const MAX_COLUMN_WIDTH = 600;

type Sized = { type: string; settings?: Record<string, unknown> };

export function clampWidth(px: number): number {
  return Math.round(Math.min(MAX_COLUMN_WIDTH, Math.max(MIN_COLUMN_WIDTH, px)));
}

/** settings.width when the column has one, else its type's default width. */
export function widthOf(column: Sized): number {
  const width = column.settings?.width;
  return typeof width === "number" && Number.isFinite(width) ? clampWidth(width) : columnWidth(column.type);
}

/** CSS grid tracks for a row: the name column, one track per value column, then the add-column track. */
export function columnTemplate(columns: Sized[]): { template: string; width: number } {
  const widths = [NAME_WIDTH, ...columns.map(widthOf), ADD_COLUMN_WIDTH];
  return { template: widths.map((w) => `${w}px`).join(" "), width: widths.reduce((sum, w) => sum + w, 0) };
}
