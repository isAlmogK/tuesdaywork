"use client";

import { SlidersHorizontalIcon } from "lucide-react";
import { ToolbarButton } from "@/board/toolbar/toolbar-button";
import {
  DropdownMenu, DropdownMenuCheckboxItem, DropdownMenuContent, DropdownMenuLabel, DropdownMenuRadioGroup,
  DropdownMenuRadioItem, DropdownMenuSeparator, DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { viewLabel } from "./header";
import type { GroupBy } from "./types";

/**
 * My Work's View menu, on the tabs line: Group by, and Show calendar events when Google Calendar is connected
 * (`showEvents` is null otherwise). Built like the board toolbar's Group by menu.
 */
export function ViewMenu({ groupBy, options, onGroupBy, showEvents, onShowEvents }: {
  groupBy: GroupBy;
  options: { value: GroupBy; label: string }[];
  onGroupBy(value: GroupBy): void;
  showEvents: boolean | null;
  onShowEvents(on: boolean): void;
}) {
  return (
    <DropdownMenu modal={false}>
      <DropdownMenuTrigger asChild>
        <ToolbarButton icon={<SlidersHorizontalIcon />} label={viewLabel(groupBy, options)} />
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end">
        <DropdownMenuLabel>Group by</DropdownMenuLabel>
        <DropdownMenuRadioGroup value={groupBy} onValueChange={(v) => onGroupBy(v as GroupBy)}>
          {options.map((o) => <DropdownMenuRadioItem key={o.value} value={o.value}>{o.label}</DropdownMenuRadioItem>)}
        </DropdownMenuRadioGroup>
        {showEvents !== null ? (
          <>
            <DropdownMenuSeparator />
            <DropdownMenuCheckboxItem checked={showEvents} onCheckedChange={(on) => onShowEvents(on === true)}>
              Show calendar events
            </DropdownMenuCheckboxItem>
          </>
        ) : null}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
