"use client";

import { CornerDownRightIcon } from "lucide-react";
import { InlineAdd } from "@/board/inline-add";
import { cn } from "@/lib/utils";
import { MY_WORK_COLUMNS, MY_WORK_COLUMNS_NO_BOARD } from "./my-work-row";
import type { MyWorkItem } from "./types";

/**
 * The box under a My Work row that adds subitems to it. It opens focused; Enter adds and stays open for the next, and
 * leaving it (Esc or clicking away) closes it.
 */
export function AddSubitemRow({ parent, showBoard, onAdd, onClose }: {
  parent: MyWorkItem; showBoard: boolean; onAdd(name: string): void; onClose(): void;
}) {
  return (
    <div role="listitem" className={cn(
      showBoard ? MY_WORK_COLUMNS : MY_WORK_COLUMNS_NO_BOARD,
      "h-10 items-center border-b border-grid-line focus-within:ring-2 focus-within:ring-inset focus-within:ring-cell-focus pointer-coarse:h-11",
    )}>
      <div aria-hidden className="flex items-center justify-center text-muted-foreground"><CornerDownRightIcon className="size-3.5" /></div>
      <div className="h-full min-w-0 pr-2" style={{ gridColumn: "2 / -1" }}>
        <InlineAdd autoFocus label={`Add subitem to ${parent.name}`} placeholder={`+ Add subitem to ${parent.name}`} onAdd={onAdd} onLeave={onClose} />
      </div>
    </div>
  );
}
