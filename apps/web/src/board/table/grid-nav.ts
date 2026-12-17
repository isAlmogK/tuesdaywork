import type { Row } from "../rows";
import type { Cursor } from "./cursor";

export type NavKey = "ArrowUp" | "ArrowDown" | "ArrowLeft" | "ArrowRight";
const NAV_KEYS: readonly string[] = ["ArrowUp", "ArrowDown", "ArrowLeft", "ArrowRight"];

export function isNavKey(key: string): key is NavKey {
  return NAV_KEYS.includes(key);
}

/** Only item and subitem rows have cells to move between. */
const navigable = (row: Row) => row.kind === "item";

export function firstCursor(rows: Row[]): Cursor | null {
  const row = rows.find(navigable);
  return row ? { rowKey: row.key, col: 0 } : null;
}

export function moveCursor(rows: Row[], cursor: Cursor, key: NavKey, colCount: (row: Row) => number): Cursor {
  const index = rows.findIndex((r) => r.key === cursor.rowKey);
  if (index < 0) return firstCursor(rows) ?? cursor;
  const row = rows[index]!;
  if (key === "ArrowLeft") return { ...cursor, col: Math.max(0, cursor.col - 1) };
  if (key === "ArrowRight") return { ...cursor, col: Math.min(colCount(row) - 1, cursor.col + 1) };
  const step = key === "ArrowDown" ? 1 : -1;
  for (let i = index + step; i >= 0 && i < rows.length; i += step) {
    const candidate = rows[i]!;
    if (navigable(candidate)) return { rowKey: candidate.key, col: Math.min(cursor.col, colCount(candidate) - 1) };
  }
  return cursor;
}
