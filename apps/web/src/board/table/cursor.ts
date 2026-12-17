export interface Cursor { rowKey: string; col: number }

/** Column 0 is the name; value columns start at 1. */
export interface GridState {
  cursor: Cursor | null;
  editing: boolean;
  select(cursor: Cursor): void;
  startEdit(cursor: Cursor): void;
  stopEdit(): void;
  /** The DOM id of a cell, which the grid names in aria-activedescendant so screen readers hear the active cell. */
  cellId(rowKey: string, col: number): string;
}

export function cellDomId(gridId: string, rowKey: string, col: number): string {
  return `${gridId}-${rowKey}-${col}`.replace(/[^\w-]/g, "_");
}

export function isActive(grid: GridState, rowKey: string, col: number): boolean {
  return grid.cursor?.rowKey === rowKey && grid.cursor.col === col;
}

/** The row holding the active cell takes the selected-row tint. */
export function isRowSelected(grid: Pick<GridState, "cursor">, rowKey: string): boolean {
  return grid.cursor?.rowKey === rowKey;
}
