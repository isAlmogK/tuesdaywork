"use client";

import type { Group } from "@/lib/types";
import { cn } from "@/lib/utils";
import { useBoardApi } from "../board-context";
import { InlineAdd } from "../inline-add";
import type { NewItemTarget } from "../new-item";
import { GroupBar } from "./group-bar";
import { STICKY_EDGE } from "./layout";

/**
 * The last row of a group (or of a parent's subitems): a full table row with its hairline, "+ Add item" in the name
 * cell where item names start, and the active-cell ring while typing.
 */
export function AddItemRow({ group, template, target, parentId }: { group: Group; template: string; target?: NewItemTarget; parentId?: string }) {
  const api = useBoardApi();
  return (
    <div role="row" className="group/add grid h-full border-b border-grid-line hover:bg-row-hover" style={{ gridTemplateColumns: template }}>
      <div
        role="gridcell"
        className={cn(
          "sticky left-[var(--sticky-left,0px)] z-[1] flex min-w-0 items-center border-r border-grid-line bg-background pr-2 group-hover/add:bg-row-hover",
          "focus-within:ring-2 focus-within:ring-inset focus-within:ring-cell-focus",
          STICKY_EDGE,
          // Lines the placeholder up with the item names (after the handle's slot, the checkbox and the subitems toggle,
          // which is 44px wide on a touch screen) or the subitem names (the block is indented).
          parentId ? "pl-3" : "pl-[74px] pointer-coarse:pl-24",
        )}
      >
        <GroupBar color={group.color} />
        <InlineAdd
          label={parentId ? "Add subitem" : `Add item to ${group.name}`}
          placeholder={parentId ? "+ Add subitem" : "+ Add item"}
          onAdd={(name) => {
            // A subitem joins its parent's board group (the row's group is a label's section when grouped by status).
            if (parentId) void api.createItem({ groupId: api.itemsById[parentId]?.groupId ?? group.id, name, parentId });
            else void api.createItem({ name, ...(target ?? { groupId: group.id }) });
          }}
        />
      </div>
      <div role="presentation" style={{ gridColumn: "2 / -1" }} />
    </div>
  );
}
