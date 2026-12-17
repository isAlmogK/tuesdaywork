"use client";

import { ChartGanttIcon } from "lucide-react";
import {
  DropdownMenu, DropdownMenuContent, DropdownMenuLabel, DropdownMenuRadioGroup, DropdownMenuRadioItem, DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { useBoardApi } from "../board-context";
import { ToolbarButton } from "../toolbar/toolbar-button";
import { timelineColumn, timelineColumns } from "./column";
import { useTimelineUrl } from "./use-timeline";

/** The Timeline's column picker, where Hide sits for the table. Hidden while the board has no Timeline column. */
export function TimelineColumnMenu() {
  const api = useBoardApi();
  const { cal, set } = useTimelineUrl();
  const options = timelineColumns(api.itemColumns);
  const column = timelineColumn(api.itemColumns, cal);
  if (!column) return null;
  return (
    <DropdownMenu modal={false}>
      <DropdownMenuTrigger asChild>
        <ToolbarButton icon={<ChartGanttIcon />} label={`Timeline column: ${column.title}`} />
      </DropdownMenuTrigger>
      <DropdownMenuContent align="start" className="max-h-80 overflow-y-auto">
        <DropdownMenuLabel>Timeline column</DropdownMenuLabel>
        <DropdownMenuRadioGroup value={column.id} onValueChange={(id) => set({ cal: id })}>
          {options.map((c) => <DropdownMenuRadioItem key={c.id} value={c.id}>{c.title}</DropdownMenuRadioItem>)}
        </DropdownMenuRadioGroup>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
