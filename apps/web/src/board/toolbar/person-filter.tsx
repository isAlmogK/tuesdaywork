"use client";

import { UserRoundIcon } from "lucide-react";
import { displayName } from "@/columns/people/value";
import { toggleId } from "@/columns/shared/labels";
import { Command, CommandEmpty, CommandGroup, CommandInput, CommandItem, CommandList } from "@/components/ui/command";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { useBoardApi } from "../board-context";
import { ME } from "../view/types";
import { useView } from "../view/view-context";
import { ToolbarButton } from "./toolbar-button";

/** Items where any People column holds one of the picked people. "Me" follows whoever opens the link. */
export function PersonFilter() {
  const api = useBoardApi();
  const { view, setView } = useView();
  const toggle = (id: string) => setView({ people: toggleId(view.people, id) });
  return (
    <Popover>
      <PopoverTrigger asChild>
        <ToolbarButton icon={<UserRoundIcon />} label="Person" count={view.people.length} />
      </PopoverTrigger>
      <PopoverContent align="start" className="w-64 p-1">
        <Command>
          <CommandInput placeholder="Find a person" />
          <CommandList>
            <CommandEmpty>No one found.</CommandEmpty>
            <CommandGroup>
              <CommandItem value="me" data-checked={view.people.includes(ME)} onSelect={() => toggle(ME)}>Me</CommandItem>
              {api.members.filter((m) => m.userId !== api.me).map((m) => (
                <CommandItem key={m.userId} value={`${displayName(m)} ${m.email}`} data-checked={view.people.includes(m.userId)} onSelect={() => toggle(m.userId)}>
                  <span className="truncate">{displayName(m)}</span>
                </CommandItem>
              ))}
            </CommandGroup>
          </CommandList>
        </Command>
      </PopoverContent>
    </Popover>
  );
}
