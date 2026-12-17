"use client";

import { ListFilterIcon, PlusIcon } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { useBoardApi } from "../board-context";
import { filterableColumns, newRule } from "../view/filter";
import type { FilterRule } from "../view/types";
import { useView } from "../view/view-context";
import { FilterRuleRow } from "./filter-rule-row";
import { ToolbarButton } from "./toolbar-button";

export function FilterMenu() {
  const api = useBoardApi();
  const { view, setView } = useView();
  const columns = filterableColumns(api.itemColumns);
  const setRules = (filters: FilterRule[]) => setView({ filters });
  return (
    <Popover>
      <PopoverTrigger asChild>
        <ToolbarButton icon={<ListFilterIcon />} label="Filter" count={view.filters.length} />
      </PopoverTrigger>
      <PopoverContent align="start" className="w-[34rem] max-w-[calc(100vw-2rem)]">
        <p className="text-xs font-medium text-muted-foreground">Show items that match all of these</p>
        {view.filters.length === 0 ? <p className="text-sm text-muted-foreground">No filters yet.</p> : null}
        <ul className="space-y-2">
          {view.filters.map((rule, index) => (
            <FilterRuleRow
              key={`${index}-${rule.columnId}-${rule.op}`}
              rule={rule}
              columns={columns}
              onChange={(next) => setRules(view.filters.map((r, i) => (i === index ? next : r)))}
              onRemove={() => setRules(view.filters.filter((_, i) => i !== index))}
            />
          ))}
        </ul>
        <div className="flex justify-between">
          <Button size="sm" variant="ghost" disabled={columns.length === 0} onClick={() => setRules([...view.filters, newRule(columns[0]!)])}>
            <PlusIcon /> Add filter
          </Button>
          {view.filters.length ? <Button size="sm" variant="ghost" onClick={() => setRules([])}>Clear all</Button> : null}
        </div>
      </PopoverContent>
    </Popover>
  );
}
