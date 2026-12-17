"use client";

import { memo } from "react";
import type { Column } from "@/lib/types";
import { cn } from "@/lib/utils";
import { isTempId } from "../items-store";
import type { ItemRow as ItemRowModel } from "../rows";
import { openItem } from "../url-actions";
import { isRowSelected, type GridState } from "./cursor";
import { NameCell } from "./name-cell";
import { RowContextMenu } from "./row-menu";
import { TableCell } from "./table-cell";

/**
 * checked: the row is in the selection (top-level rows only). dimmed: the row is being dragged. Memoised: checking one
 * row re-renders that row alone, as the table passes each row its own booleans and stable callbacks.
 */
export const ItemRow = memo(function ItemRow({ row, columns, template, grid, checked, dimmed = false, onCheck, onToggleExpand }: {
  row: ItemRowModel; columns: Column[]; template: string; grid: GridState; checked: boolean; dimmed?: boolean;
  onCheck(itemId: string, range: boolean): void; onToggleExpand(itemId: string): void;
}) {
  const active = isRowSelected(grid, row.key);
  const tinted = active || checked;
  const nameCursor = { rowKey: row.key, col: 0 };
  return (
    <RowContextMenu
      item={row.item}
      disabled={isTempId(row.item.id)}
      onOpen={() => {
        grid.select(nameCursor);
        openItem(row.item.id);
      }}
      onRename={() => grid.startEdit(nameCursor)}
    >
      <div
        role="row"
        // Top-level rows can be selected (their checkbox); subitem rows can't, so they say nothing.
        aria-selected={row.depth === 0 ? checked : undefined}
        // The row's tint (active or selected): hover-only controls show and avatar rings match it.
        data-selected={tinted || undefined}
        className={cn("group/row grid h-full border-b border-grid-line", tinted ? "bg-row-selected" : "hover:bg-row-hover", dimmed && "opacity-50")}
        style={{ gridTemplateColumns: template }}
      >
        <NameCell row={row} grid={grid} tinted={tinted} checked={checked} onCheck={onCheck} onToggleExpand={onToggleExpand} />
        {columns.map((column, index) => (
          <TableCell key={column.id} item={row.item} column={column} rowKey={row.key} col={index + 1} grid={grid} />
        ))}
        <div role="presentation" className="border-l border-grid-line" />
      </div>
    </RowContextMenu>
  );
});
