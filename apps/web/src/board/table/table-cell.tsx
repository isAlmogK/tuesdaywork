"use client";

import { useEffect, useRef } from "react";
import { isReadOnlyColumn } from "@/columns/meta";
import { uiFor } from "@/columns/registry";
import type { Column, Item } from "@/lib/types";
import { useBoardApi } from "../board-context";
import { isTempId, sameValue } from "../items-store";
import { isActive, type GridState } from "./cursor";

export function TableCell({ item, column, rowKey, col, grid }: { item: Item; column: Column; rowKey: string; col: number; grid: GridState }) {
  const api = useBoardApi();
  const ui = uiFor(column.type);
  const ref = useRef<HTMLDivElement>(null);
  const active = isActive(grid, rowKey, col);
  const editing = active && grid.editing;
  const value = item.values[column.id];
  const readOnly = !ui || isTempId(item.id) || isReadOnlyColumn(column);

  function commit(next: unknown) {
    grid.stopEdit();
    if (!sameValue(next, value)) api.updateItem(item.id, { values: { [column.id]: next } });
  }

  // A click or Enter puts the active cell in edit mode. Read-only cells leave it at once; toggles flip instead.
  // Only `editing` matters here: the other values are read fresh on that render.
  useEffect(() => {
    if (!editing) return;
    if (readOnly) grid.stopEdit();
    else if (ui?.toggle) commit(ui.toggle(value));
  }, [editing]);

  useEffect(() => {
    if (active) ref.current?.scrollIntoView({ block: "nearest", inline: "nearest" });
  }, [active]);

  return (
    <div
      ref={ref}
      id={grid.cellId(rowKey, col)}
      role="gridcell"
      aria-selected={active}
      aria-readonly={readOnly || undefined}
      data-column={column.title}
      data-active={active || undefined}
      // The active ring is an overlay (after:) so it stays visible over a solid status fill.
      className="relative flex min-w-0 items-center border-l border-grid-line data-[active]:after:pointer-events-none data-[active]:after:absolute data-[active]:after:inset-0 data-[active]:after:ring-2 data-[active]:after:ring-inset data-[active]:after:ring-cell-focus"
      onClick={(e) => {
        e.stopPropagation();
        if (!editing) grid.startEdit({ rowKey, col });
      }}
    >
      {ui ? <ui.Cell value={value} column={column} item={item} ctx={api.cellContext} /> : <span className="px-cell text-xs text-muted-foreground">Unsupported</span>}
      {editing && !readOnly && ui?.Editor ? (
        <ui.Editor value={value} column={column} item={item} ctx={api.cellContext} onCommit={commit} onCancel={grid.stopEdit} />
      ) : null}
    </div>
  );
}
