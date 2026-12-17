"use client";

import { isTempId } from "@/board/items-store";
import { CellText } from "../shared/cell-text";
import type { CellProps, ColumnUi } from "../types";

function ItemIdCell({ item }: CellProps<null>) {
  return (
    <CellText className="font-mono text-xs text-muted-foreground" title={item.id}>
      {isTempId(item.id) ? "…" : item.id.slice(0, 8)}
    </CellText>
  );
}

// Item ID: read-only; sorts by creation time.
export const itemId: ColumnUi<null> = { Cell: ItemIdCell, sortValue: (_value, _column, item) => item.createdAt };
