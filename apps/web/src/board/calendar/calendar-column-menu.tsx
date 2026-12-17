"use client";

import { CalendarIcon } from "lucide-react";
import {
  DropdownMenu, DropdownMenuContent, DropdownMenuLabel, DropdownMenuRadioGroup, DropdownMenuRadioItem, DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { useBoardApi } from "../board-context";
import { ToolbarButton } from "../toolbar/toolbar-button";
import { calendarColumn, calendarColumns } from "./column";
import { useCalendarUrl } from "./use-calendar";

/** The Calendar's "Date column" picker, where Group by sits for the table. Hidden while the board has no such column. */
export function CalendarColumnMenu() {
  const api = useBoardApi();
  const { cal, set } = useCalendarUrl();
  const options = calendarColumns(api.itemColumns);
  const column = calendarColumn(api.itemColumns, cal);
  if (!column) return null;
  return (
    <DropdownMenu modal={false}>
      <DropdownMenuTrigger asChild>
        <ToolbarButton icon={<CalendarIcon />} label={`Date column: ${column.title}`} />
      </DropdownMenuTrigger>
      <DropdownMenuContent align="start" className="max-h-80 overflow-y-auto">
        <DropdownMenuLabel>Date column</DropdownMenuLabel>
        <DropdownMenuRadioGroup value={column.id} onValueChange={(id) => set({ cal: id })}>
          {options.map((c) => <DropdownMenuRadioItem key={c.id} value={c.id}>{c.title}</DropdownMenuRadioItem>)}
        </DropdownMenuRadioGroup>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
