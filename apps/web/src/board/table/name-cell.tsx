"use client";

import { useDraggable } from "@dnd-kit/react";
import { ChevronDownIcon, ChevronRightIcon, GripVerticalIcon, MessageCircleIcon, MessageCirclePlusIcon, PlusIcon } from "lucide-react";
import { use } from "react";
import { InlineInput } from "@/components/inline-edit";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import type { Item } from "@/lib/types";
import { cn } from "@/lib/utils";
import { useBoardApi } from "../board-context";
import { isTempId } from "../items-store";
import type { ItemRow } from "../rows";
import { openItem } from "../url-actions";
import { commentLabel } from "./comment-label";
import { isActive, type GridState } from "./cursor";
import { GroupBar } from "./group-bar";
import { STICKY_EDGE } from "./layout";
import { RowDragContext, type RowDragApi } from "./row-drag";
import { RowMenuButton } from "./row-menu";

// Hover-only controls also show on the active and selected rows, while anything in the row has focus, and always on
// touch screens.
const REVEAL = "opacity-0 group-hover/row:opacity-100 group-focus-within/row:opacity-100 group-data-[selected]/row:opacity-100 focus-visible:opacity-100 [@media(hover:none)]:opacity-100";
// The drag handle shows on hover and on the active and selected rows, and stays while its row is dragged. Touch
// screens have none (rows move through the row menu there); the checkbox's touch hit area covers its slot.
const HANDLE = "opacity-0 group-hover/row:opacity-100 group-data-[selected]/row:opacity-100 data-[dragging]:opacity-100 [@media(hover:none)]:hidden pointer-coarse:hidden";

/**
 * The sticky first cell. A top-level row starts with its drag handle (in a 16px slot, data-slot="row-handle"), then its
 * checkbox, the subitems toggle, the name, its update bubble and the ⋯ menu. A subitem row has the name, bubble and ⋯.
 * tinted: the row is the active one or a selected one, so the sticky cell repeats its tint.
 */
export function NameCell({ row, grid, tinted, checked, onCheck, onToggleExpand }: {
  row: ItemRow; grid: GridState; tinted: boolean; checked: boolean; onCheck(itemId: string, range: boolean): void; onToggleExpand(itemId: string): void;
}) {
  const api = useBoardApi();
  const drag = use(RowDragContext);
  const { item } = row;
  const cursor = { rowKey: row.key, col: 0 };
  const active = isActive(grid, row.key, 0);
  const renaming = active && grid.editing;
  const temp = isTempId(item.id);
  const noSubitems = row.subitemCount === 0 && !row.expanded;

  return (
    <div
      id={grid.cellId(row.key, 0)}
      role="gridcell"
      aria-selected={active}
      data-column="Name"
      data-active={active || undefined}
      className={cn(
        "sticky left-[var(--sticky-left,0px)] z-[1] flex min-w-0 items-center gap-1 border-r border-grid-line pr-1 data-[active]:ring-2 data-[active]:ring-inset data-[active]:ring-cell-focus",
        STICKY_EDGE,
        // The sticky cell paints its own background, so it repeats the row's tint.
        tinted ? "bg-row-selected" : "bg-background group-hover/row:bg-row-hover",
      )}
      style={{ paddingLeft: row.depth === 0 ? 8 : 12 }}
      onClick={() => grid.select(cursor)}
    >
      <GroupBar color={row.group.color} />
      {row.depth === 0 ? (
        <>
          {/* The drag handle's slot. A row still saving has no handle, as it has no checkbox. */}
          <span data-slot="row-handle" className="flex w-4 shrink-0 items-center justify-center self-stretch">
            {drag?.enabled && !temp ? <RowHandle item={item} drag={drag} /> : null}
          </span>
          <span className="flex size-4 shrink-0 items-center">
            {temp ? null : (
              <Checkbox
                checked={checked}
                aria-label={`Select ${item.name}`}
                // The hit area reaches 4px sideways only, so it never covers the handle's slot. On a touch screen (no
                // handle) it is 44px: over the handle's slot to the left, up to the subitems toggle on the right.
                className={cn("after:-inset-x-1 pointer-coarse:after:-start-6 pointer-coarse:after:-end-1 pointer-coarse:after:-inset-y-3.5", !checked && REVEAL)}
                onClick={(e) => {
                  e.stopPropagation();
                  onCheck(item.id, e.shiftKey);
                  // By mouse, the row becomes the active one and the grid takes focus, so x, the arrows and Esc work
                  // straight away. By keyboard (Space), focus stays on the checkbox.
                  if (e.detail > 0) grid.select(cursor);
                }}
                // Shift-click would extend the page's text selection.
                onMouseDown={(e) => { if (e.shiftKey) e.preventDefault(); }}
              />
            )}
          </span>
        </>
      ) : null}
      {row.depth === 0 ? (
        <button
          type="button"
          aria-label={row.expanded ? `Hide subitems of ${item.name}` : `Show subitems of ${item.name}`}
          aria-expanded={row.expanded}
          // On a touch screen 44px wide, and 44px tall through its hit area, so the 40px row keeps its height.
          className={cn(
            "relative flex h-6 shrink-0 items-center gap-0.5 rounded-sm px-1 text-xs tabular-nums text-muted-foreground hover:bg-accent",
            "pointer-coarse:min-w-11 pointer-coarse:justify-center pointer-coarse:after:absolute pointer-coarse:after:inset-x-0 pointer-coarse:after:-inset-y-2.5",
            noSubitems && REVEAL,
          )}
          onClick={(e) => {
            e.stopPropagation();
            onToggleExpand(item.id);
          }}
        >
          {noSubitems ? <PlusIcon className="size-3.5" /> : row.expanded ? <ChevronDownIcon className="size-3.5" /> : <ChevronRightIcon className="size-3.5" />}
          {row.subitemCount > 0 ? row.subitemCount : null}
        </button>
      ) : null}
      {renaming ? (
        <InlineInput
          defaultValue={item.name}
          ariaLabel="Item name"
          selectAll
          onSubmit={(name) => {
            grid.stopEdit();
            api.updateItem(item.id, { name });
          }}
          onCancel={grid.stopEdit}
        />
      ) : (
        <>
          <button
            type="button"
            disabled={temp}
            className="min-w-0 flex-1 truncate text-left text-sm hover:underline disabled:opacity-60"
            onClick={(e) => {
              e.stopPropagation();
              grid.select(cursor);
              openItem(item.id);
            }}
          >
            {item.name}
          </button>
          {temp ? null : (
            <CommentBubble
              count={item.commentCount}
              onOpen={() => {
                grid.select(cursor);
                openItem(item.id); // the panel opens on its Updates tab
              }}
            />
          )}
          {temp ? null : (
            <RowMenuButton
              item={item}
              className={REVEAL}
              onOpen={() => {
                grid.select(cursor);
                openItem(item.id);
              }}
              onRename={() => grid.startEdit(cursor)}
            />
          )}
        </>
      )}
    </div>
  );
}

/**
 * What picks a row up (dnd-kit's pointer sensor on this button alone; the table works out where it lands). Not a tab
 * stop: the row menu's Move up, Move down and Move to group do what a drag does. While a sort is on it is off, with a
 * tooltip saying why.
 */
function RowHandle({ item, drag }: { item: Item; drag: RowDragApi }) {
  const { blocked } = drag;
  const { ref, isDragging } = useDraggable({ id: item.id, disabled: blocked !== null });
  const handle = (
    <button
      ref={ref}
      type="button"
      tabIndex={-1}
      aria-label={`Drag ${item.name}`}
      aria-describedby={drag.hintId}
      data-dragging={isDragging || undefined}
      className={cn(
        "flex h-6 w-4 items-center justify-center rounded-sm text-muted-foreground",
        blocked ? "cursor-not-allowed" : "cursor-grab hover:text-foreground",
        HANDLE,
      )}
      // Pressing it neither moves focus off the grid nor starts a text selection; a click without a drag does nothing
      // (it doesn't select the row, open the item or move the cursor).
      onMouseDown={(e) => e.preventDefault()}
      onClick={(e) => e.stopPropagation()}
    >
      <GripVerticalIcon className="size-4" />
    </button>
  );
  if (!blocked) return handle;
  return (
    <Tooltip>
      <TooltipTrigger asChild>{handle}</TooltipTrigger>
      <TooltipContent>{blocked}</TooltipContent>
    </Tooltip>
  );
}

/** The item's update count at the end of its name, which opens its updates. With none, a faint plus bubble on hover or focus. */
function CommentBubble({ count, onOpen }: { count: number; onOpen(): void }) {
  const label = commentLabel(count);
  return (
    <Tooltip>
      <TooltipTrigger asChild>
        <Button
          size="xs"
          variant="ghost"
          aria-label={label}
          className={cn(
            "shrink-0 gap-0.5 px-1 text-muted-foreground hover:text-foreground pointer-coarse:h-11 pointer-coarse:min-w-11",
            count === 0 && REVEAL,
          )}
          onClick={(e) => {
            e.stopPropagation();
            onOpen();
          }}
        >
          {count === 0 ? <MessageCirclePlusIcon className="size-4" /> : <MessageCircleIcon className="size-4" />}
          {count > 0 ? <span className="text-xs tabular-nums">{count}</span> : null}
        </Button>
      </TooltipTrigger>
      <TooltipContent>{label}</TooltipContent>
    </Tooltip>
  );
}
