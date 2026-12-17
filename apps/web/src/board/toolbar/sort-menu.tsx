"use client";

import { ArrowUpDownIcon, PlusIcon, XIcon } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { cn } from "@/lib/utils";
import { useBoardApi } from "../board-context";
import type { SortRule } from "../view/types";
import { useView } from "../view/view-context";
import { nextSortRule, sortFields } from "./options";
import { SELECT_CLASS, ToolbarButton } from "./toolbar-button";

export function SortMenu() {
  const api = useBoardApi();
  const { view, setView } = useView();
  const fields = sortFields(api.itemColumns);
  const next = nextSortRule(view.sorts, api.itemColumns);
  const setSorts = (sorts: SortRule[]) => setView({ sorts });
  const change = (index: number, patch: Partial<SortRule>) => setSorts(view.sorts.map((r, i) => (i === index ? { ...r, ...patch } : r)));
  return (
    <Popover>
      <PopoverTrigger asChild>
        <ToolbarButton icon={<ArrowUpDownIcon />} label="Sort" count={view.sorts.length} />
      </PopoverTrigger>
      <PopoverContent align="start" className="w-96">
        {view.sorts.length === 0 ? <p className="text-sm text-muted-foreground">Items keep the board order.</p> : null}
        <ol className="space-y-1.5">
          {view.sorts.map((rule, index) => (
            <li key={`${index}-${rule.columnId}`} className="flex items-center gap-1.5">
              <span className="w-14 shrink-0 text-xs text-muted-foreground">{index === 0 ? "Sort by" : "then by"}</span>
              <Select value={rule.columnId} onValueChange={(v) => change(index, { columnId: v })}>
                <SelectTrigger aria-label={`Sort field ${index + 1}`} className={SELECT_CLASS}><SelectValue /></SelectTrigger>
                <SelectContent>
                  {fields.map((f) => (
                    <SelectItem key={f.id} value={f.id} disabled={f.id !== rule.columnId && view.sorts.some((s) => s.columnId === f.id)}>{f.title}</SelectItem>
                  ))}
                </SelectContent>
              </Select>
              <Select value={rule.dir} onValueChange={(v) => change(index, { dir: v as SortRule["dir"] })}>
                <SelectTrigger aria-label={`Sort direction ${index + 1}`} className={cn(SELECT_CLASS, "shrink-0")}><SelectValue /></SelectTrigger>
                <SelectContent>
                  <SelectItem value="asc">Ascending</SelectItem>
                  <SelectItem value="desc">Descending</SelectItem>
                </SelectContent>
              </Select>
              <Button size="icon-sm" variant="ghost" aria-label="Remove sort" className="ml-auto" onClick={() => setSorts(view.sorts.filter((_, i) => i !== index))}>
                <XIcon />
              </Button>
            </li>
          ))}
        </ol>
        <div className="flex justify-between">
          <Button size="sm" variant="ghost" disabled={!next} onClick={() => next && setSorts([...view.sorts, next])}>
            <PlusIcon /> Add sort
          </Button>
          {view.sorts.length ? <Button size="sm" variant="ghost" onClick={() => setSorts([])}>Clear</Button> : null}
        </div>
      </PopoverContent>
    </Popover>
  );
}
