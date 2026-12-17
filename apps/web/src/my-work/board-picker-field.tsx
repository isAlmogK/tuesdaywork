"use client";

import { ChevronDownIcon } from "lucide-react";
import { useState } from "react";
import { Command, CommandEmpty, CommandGroup, CommandInput, CommandItem, CommandList, CommandSeparator } from "@/components/ui/command";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { cn } from "@/lib/utils";
import { chipClass } from "./add-row";
import { boardGroups, boardLabel, filterBoards, type BoardOption } from "./board-picker";

/** A searchable board list (by board, workspace or team name), grouped by team when there are 2+. compact: a small chip
 *  with the board's name, for My Work's add row and New task. filled: the compact chip takes the neutral fill of a
 *  chip that holds a value (the add row, where the board is always chosen). */
export function BoardPicker({ labelId, label, boards, value, onChange, disabled, compact = false, filled = false }: {
  labelId?: string; label?: string; boards: BoardOption[]; value: string; onChange(id: string): void; disabled?: boolean; compact?: boolean;
  filled?: boolean;
}) {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const manyTeams = new Set(boards.map((b) => b.teamId)).size > 1;
  const chosen = boards.find((b) => b.id === value);
  const groups = boardGroups(filterBoards(boards, query), manyTeams);
  const setOpenAndReset = (next: boolean) => {
    setOpen(next);
    if (!next) setQuery("");
  };

  return (
    <Popover open={open} onOpenChange={setOpenAndReset} modal>
      <PopoverTrigger asChild>
        <button type="button" role="combobox" aria-expanded={open} aria-haspopup="listbox" aria-labelledby={labelId} aria-label={labelId ? undefined : label} disabled={disabled}
          className={compact
            ? cn(chipClass(filled && chosen !== undefined), "max-w-40 min-w-0")
            : "flex h-8 w-full min-w-0 items-center justify-between gap-2 rounded-md border border-input bg-transparent px-2.5 text-left text-sm outline-none transition-colors focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/50 disabled:cursor-not-allowed disabled:opacity-50 dark:bg-input/30 pointer-coarse:h-11"}>
          <span className="min-w-0 truncate">{chosen ? (compact ? chosen.name : `${manyTeams ? `${chosen.teamName} / ` : ""}${boardLabel(chosen)}`) : "Choose a board"}</span>
          <ChevronDownIcon aria-hidden className={compact ? "size-3 shrink-0" : "size-4 shrink-0 text-muted-foreground"} />
        </button>
      </PopoverTrigger>
      <PopoverContent align="start" className="w-(--radix-popover-trigger-width) min-w-64 gap-0 overflow-hidden p-0">
        <Command shouldFilter={false} loop defaultValue={value} className="outline-none">
          <CommandInput placeholder="Search boards…" aria-label="Search boards" value={query} onValueChange={setQuery} />
          <CommandList className="max-h-80">
            <CommandEmpty className="py-3 text-muted-foreground">No matches.</CommandEmpty>
            {groups.map((group, i) => (
              <div key={group.heading ?? "all"}>
                {i > 0 ? <CommandSeparator /> : null}
                <CommandGroup heading={group.heading}>
                  {group.boards.map((b) => (
                    <CommandItem key={b.id} value={b.id} data-checked={b.id === value} className="h-8 gap-2 rounded-sm py-0 text-sm pointer-coarse:h-11"
                      onSelect={() => { onChange(b.id); setOpenAndReset(false); }}>
                      <span className="min-w-0 truncate">{boardLabel(b)}</span>
                    </CommandItem>
                  ))}
                </CommandGroup>
              </div>
            ))}
          </CommandList>
        </Command>
      </PopoverContent>
    </Popover>
  );
}
