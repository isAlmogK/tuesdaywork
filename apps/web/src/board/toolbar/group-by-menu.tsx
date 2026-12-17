"use client";

import { LayersIcon } from "lucide-react";
import {
  DropdownMenu, DropdownMenuContent, DropdownMenuLabel, DropdownMenuRadioGroup, DropdownMenuRadioItem, DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { useBoardApi } from "../board-context";
import { groupByParam } from "../view/codec";
import { useView } from "../view/view-context";
import { groupByLabel, groupByOptions } from "./options";
import { ToolbarButton } from "./toolbar-button";

export function GroupByMenu() {
  const api = useBoardApi();
  const { groupBy, setView } = useView();
  const options = groupByOptions(api.itemColumns);
  return (
    <DropdownMenu modal={false}>
      <DropdownMenuTrigger asChild>
        <ToolbarButton icon={<LayersIcon />} label={`Group by: ${groupByLabel(groupBy, api.itemColumns)}`} />
      </DropdownMenuTrigger>
      <DropdownMenuContent align="start" className="max-h-80 overflow-y-auto">
        <DropdownMenuLabel>Group by</DropdownMenuLabel>
        <DropdownMenuRadioGroup
          value={groupByParam(groupBy) ?? "groups"}
          onValueChange={(key) => {
            const option = options.find((o) => o.key === key);
            if (option) setView({ groupBy: option.groupBy });
          }}
        >
          {options.map((o) => <DropdownMenuRadioItem key={o.key} value={o.key}>{o.label}</DropdownMenuRadioItem>)}
        </DropdownMenuRadioGroup>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
