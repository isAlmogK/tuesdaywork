"use client";

import { PlusIcon } from "lucide-react";
import { useRef, useState } from "react";
import { Command, CommandGroup, CommandInput, CommandItem, CommandList } from "@/components/ui/command";
import { LabelPill } from "../shared/label-pill";
import { addLabel, nextLabelColor, readLabels, sameIds, toggleId, withLabels, type Label } from "../shared/labels";
import { PopoverEditor } from "../shared/popover-editor";
import type { CellProps, ColumnUi, EditorProps } from "../types";

function DropdownCell({ value, column }: CellProps<string[]>) {
  const options = readLabels(column.settings, "options");
  const picked = (value ?? []).map((id) => options.find((o) => o.id === id)).filter((o): o is Label => o !== undefined);
  return (
    <div className="flex h-full min-w-0 items-center gap-1 overflow-hidden px-cell">
      {picked.map((o) => <LabelPill key={o.id} label={o} className="shrink-0" />)}
    </div>
  );
}

function DropdownEditor({ value, column, ctx, onCommit, onCancel }: EditorProps<string[]>) {
  const options = readLabels(column.settings, "options");
  const multiple = column.settings.multiple !== false;
  const [selected, setSelectedState] = useState<string[]>(value ?? []);
  // The ref holds the picks between renders, so a close right after Create sees the new option.
  const selectedRef = useRef(selected);
  const setSelected = (next: string[]) => {
    selectedRef.current = next;
    setSelectedState(next);
  };
  const creating = useRef<Promise<void>>(Promise.resolve());
  const closed = useRef(false);
  const [query, setQuery] = useState("");
  const name = query.trim();
  const canCreate = name !== "" && !options.some((o) => o.name.toLowerCase() === name.toLowerCase());
  // Picks stay here and save once when the picker closes (a click outside or Esc), as in the People picker.
  // Closing with nothing changed saves nothing, and waits for an option still being created (Esc right after Create).
  const close = () => {
    if (closed.current) return;
    closed.current = true;
    void creating.current.then(() => {
      const picks = selectedRef.current;
      if (sameIds(picks, value ?? [])) onCancel();
      else onCommit(picks.length ? picks : null);
    });
  };
  const pick = (id: string) => {
    if (multiple) setSelected(toggleId(selectedRef.current, id));
    else onCommit(selected[0] === id ? null : [id]);
  };

  function create() {
    const next = addLabel(options, name, nextLabelColor(options));
    const created = next[next.length - 1]!;
    // Save the new option before selecting it: core only accepts option ids that exist.
    creating.current = ctx.updateColumnSettings(column.id, withLabels(column.settings, next, "options")).then((saved) => {
      if (!saved) return;
      // Clear the box only if it still holds this name: anything typed while the save ran (the next option) stays.
      setQuery((q) => (q.trim() === name ? "" : q));
      if (multiple) setSelected([...selectedRef.current, created.id]);
      else onCommit([created.id]);
    }).catch(() => undefined); // A failed save must never keep the picker from closing.
  }

  return (
    <PopoverEditor onClose={close}>
      <Command>
        <CommandInput autoFocus placeholder="Find or create an option" value={query} onValueChange={setQuery} />
        <CommandList>
          <CommandGroup>
            {options.map((o) => (
              <CommandItem key={o.id} value={`${o.name} ${o.id}`} data-checked={selected.includes(o.id)} onSelect={() => pick(o.id)}>
                <LabelPill label={o} />
              </CommandItem>
            ))}
          </CommandGroup>
          {/* Outside the group: cmdk hides a group when none of its own items match, which hid Create for every new name. */}
          {canCreate ? (
            <CommandItem forceMount value={`create ${name}`} onSelect={create}>
              <PlusIcon /> Create “{name}”
            </CommandItem>
          ) : null}
        </CommandList>
      </Command>
    </PopoverEditor>
  );
}

// Dropdown: option ids from settings.options (one when multiple is false); sorts by the first option's name.
export const dropdown: ColumnUi<string[]> = {
  Cell: DropdownCell,
  Editor: DropdownEditor,
  sortValue: (value, column) => {
    const first = readLabels(column.settings, "options").find((o) => o.id === value?.[0]);
    return first ? first.name.toLowerCase() : null;
  },
};
