"use client";

import { XIcon } from "lucide-react";
import { useState } from "react";
import { Command, CommandEmpty, CommandGroup, CommandInput, CommandItem, CommandList } from "@/components/ui/command";
import type { Member } from "@/lib/types";
import { textKey } from "../shared/compare";
import { sameIds, toggleId } from "../shared/labels";
import { PopoverEditor } from "../shared/popover-editor";
import type { CellProps, ColumnUi, EditorProps } from "../types";
import { PeopleAvatars, PersonAvatar } from "./avatars";
import { displayName } from "./value";

function PeopleCell({ value, ctx }: CellProps<string[]>) {
  return (
    <div className="flex h-full items-center px-cell">
      <PeopleAvatars ids={value ?? []} members={ctx.members} />
    </div>
  );
}

function PeopleEditor({ value, column, ctx, onCommit, onCancel }: EditorProps<string[]>) {
  const multiple = column.settings.multiple !== false;
  const [selected, setSelected] = useState<string[]>(value ?? []);
  const picked = selected.map((id) => ctx.members.find((m) => m.userId === id)).filter((m): m is Member => m !== undefined);
  // Picks stay here and save once when the picker closes (a click outside or Esc): every save notifies the item's
  // people, so one visit is one round of notifications. Closing with nothing changed saves nothing.
  const close = () => (sameIds(selected, value ?? []) ? onCancel() : onCommit(selected.length ? selected : null));
  // One person per cell: picking saves and closes at once; picking the current person clears.
  const pick = (userId: string) => {
    if (multiple) setSelected((s) => toggleId(s, userId));
    else onCommit(selected[0] === userId ? null : [userId]);
  };
  return (
    <PopoverEditor onClose={close}>
      {/* Outside Command: cmdk turns Enter anywhere inside it into picking the highlighted row. */}
      {picked.length ? (
        <div className="flex flex-wrap gap-1 border-b p-1.5">
          {picked.map((m) => (
            <span key={m.userId} className="inline-flex min-w-0 max-w-full items-center gap-1 rounded-sm bg-muted py-0.5 pr-1 pl-0.5 text-xs">
              <PersonAvatar member={m} aria-hidden className="data-[size=sm]:size-5" />
              <span className="truncate">{displayName(m)}</span>
              <button
                type="button"
                aria-label={`Remove ${displayName(m)}`}
                className="rounded-sm text-muted-foreground hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none"
                onClick={() => setSelected((s) => s.filter((id) => id !== m.userId))}
              >
                <XIcon className="size-3" aria-hidden />
              </button>
            </span>
          ))}
        </div>
      ) : null}
      <Command>
        <CommandInput autoFocus placeholder="Find a person" />
        <CommandList>
          <CommandEmpty>No one found.</CommandEmpty>
          <CommandGroup>
            {ctx.members.map((m) => (
              // The email isn't shown (it cut the row off) but still matches a search, shows on hover, and is read out
              // so two people with the same name can be told apart.
              <CommandItem key={m.userId} value={`${displayName(m)} ${m.email}`} title={m.email} data-checked={selected.includes(m.userId)} onSelect={() => pick(m.userId)}>
                <PersonAvatar member={m} aria-hidden />
                <span className="truncate">{displayName(m)}</span>
                {m.name.trim() ? <span className="sr-only">{m.email}</span> : null}
              </CommandItem>
            ))}
          </CommandGroup>
        </CommandList>
      </Command>
    </PopoverEditor>
  );
}

// People: member user ids from members.list; sorts by the first person's name.
export const people: ColumnUi<string[]> = {
  Cell: PeopleCell,
  Editor: PeopleEditor,
  sortValue: (value, _column, _item, ctx) => {
    const first = ctx.members.find((m) => m.userId === value?.[0]);
    return first ? textKey(displayName(first)) : null;
  },
};
