"use client";

import { useDraggable } from "@dnd-kit/react";
import { ChevronDownIcon, ChevronRightIcon, GripVerticalIcon } from "lucide-react";
import { useId, useState, type ComponentProps } from "react";
import { InlineEdit } from "@/components/inline-edit";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { accentColor } from "@/columns/shared/label-colors";
import type { Group } from "@/lib/types";
import { useBoardApi } from "../board-context";
import { GroupMenu } from "./group-menu";
import { groupDragId } from "./group-order";

/**
 * virtual: a section built from a column (a label, a person, a week); it can't be renamed or deleted.
 * steps: the group menu's Move up and Move down. checked: whether the section's items (as the view shows them) are all selected, some, or none; null when it has none.
 */
export function GroupHeaderRow({ group, count, collapsed, virtual, steps, checked, onCheck, onToggle }: {
  group: Group; count: number; collapsed: boolean; virtual: boolean; steps: ComponentProps<typeof GroupMenu>["steps"]; checked: boolean | "indeterminate" | null; onCheck(): void; onToggle(): void;
}) {
  const api = useBoardApi();
  const [renaming, setRenaming] = useState(false);
  const color = accentColor(group.color);
  return (
    <div role="row" aria-expanded={!collapsed} className="group/head flex h-full items-end pb-1.5">
      {/* The checkbox lines up with the rows' checkboxes (after the drag handle's slot). */}
      <div role="gridcell" className="sticky left-0 flex min-w-0 items-center gap-1.5 pl-7" style={{ color }}>
        {virtual ? null : <GroupHandle group={group} />}
        <span className="flex size-4 shrink-0 items-center">
          {checked === null ? null : (
            <Checkbox
              checked={checked}
              aria-label={`Select all in ${group.name}`}
              className="after:-inset-x-1"
              onClick={(e) => {
                e.preventDefault(); // the selection decides what it shows
                onCheck();
              }}
            />
          )}
        </span>
        <Button size="icon-xs" variant="ghost" aria-label={collapsed ? `Expand ${group.name}` : `Collapse ${group.name}`} onClick={onToggle} style={{ color }}>
          {collapsed ? <ChevronRightIcon /> : <ChevronDownIcon />}
        </Button>
        {virtual ? (
          <span className="truncate text-sm font-semibold">{group.name}</span>
        ) : (
          <InlineEdit
            value={group.name}
            label="Group name"
            editing={renaming}
            onEditingChange={setRenaming}
            onSave={(name) => void api.updateGroup(group.id, { name })}
            className="text-sm font-semibold"
          />
        )}
        <span className="shrink-0 text-xs tabular-nums text-muted-foreground">{count} {count === 1 ? "item" : "items"}</span>
        {virtual ? null : <GroupMenu group={group} steps={steps} onRename={() => setRenaming(true)} />}
      </div>
    </div>
  );
}

/**
 * What picks a group up, in the slot the rows' handles use (the table works out where it lands). Not a tab stop, and
 * not on touch screens: the group menu's Move up and Move down do what a drag does.
 */
function GroupHandle({ group }: { group: Group }) {
  const { ref, isDragging } = useDraggable({ id: groupDragId(group.id) });
  const hintId = useId();
  return (
    <>
      <button
        ref={ref}
        type="button"
        tabIndex={-1}
        aria-label={`Drag the ${group.name} group`}
        // In place of dnd-kit's own words, which offer the keyboard: this handle has the pointer only.
        aria-describedby={hintId}
        data-dragging={isDragging || undefined}
        className="absolute left-2 flex h-6 w-4 cursor-grab items-center justify-center rounded-sm text-muted-foreground opacity-0 group-hover/head:opacity-100 hover:text-foreground data-[dragging]:opacity-100 pointer-coarse:hidden [@media(hover:none)]:hidden"
        // Pressing it neither moves focus off the grid nor starts a text selection.
        onMouseDown={(e) => e.preventDefault()}
      >
        <GripVerticalIcon className="size-4" />
      </button>
      <span id={hintId} className="sr-only">Drag to move the group, or use its menu to move it up or down.</span>
    </>
  );
}
