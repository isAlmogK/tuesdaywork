"use client";

import { useDraggable } from "@dnd-kit/react";
import type { Item } from "@/lib/types";
import { cn } from "@/lib/utils";
import { useBoardApi } from "../board-context";
import { CHIP_CLASS, chipStyle, groupColor, useClickOpen, type DragData } from "./month-grid";

/**
 * The 280px "No date" list beside the month (spec "Calendar"): the view's items without a value in the column (search,
 * Person and Filter apply), each draggable onto a day, which gives it that date. A click opens the item.
 */
export function NoDateList({ items, movable }: { items: Item[]; movable: boolean }) {
  return (
    <aside aria-label="No date" className="flex w-70 shrink-0 flex-col border-l border-grid-line">
      <div className="flex h-8 shrink-0 items-center gap-1 border-b border-grid-line bg-header-bg px-3 text-xs text-muted-foreground">
        No date <span className="tabular-nums">· {items.length}</span>
      </div>
      {items.length === 0 ? (
        <p className="px-3 py-2 text-xs text-muted-foreground">Every item has a date.</p>
      ) : (
        <ul className="flex min-h-0 flex-1 flex-col gap-1 overflow-y-auto p-2">
          {items.map((item) => (
            <li key={item.id}>
              <NoDateRow item={item} movable={movable} />
            </li>
          ))}
        </ul>
      )}
    </aside>
  );
}

function NoDateRow({ item, movable }: { item: Item; movable: boolean }) {
  const api = useBoardApi();
  const data: DragData = { itemId: item.id, mode: "move" };
  const { ref, isDragging } = useDraggable({ id: `undated:${item.id}`, data, disabled: !movable });
  const click = useClickOpen(item.id);
  return (
    <button
      ref={ref}
      type="button"
      data-dragging={isDragging || undefined}
      className={cn(CHIP_CLASS, "h-8 text-sm", movable ? "cursor-grab" : "cursor-pointer", "data-[dragging]:shadow-md")}
      style={chipStyle(groupColor(item, api.board.groups), false)}
      {...click}
    >
      <span className="block truncate">{item.name}</span>
    </button>
  );
}
