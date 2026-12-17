"use client";

import { PencilIcon, XIcon } from "lucide-react";
import { useState } from "react";
import { Button } from "@/components/ui/button";
import { Command, CommandEmpty, CommandGroup, CommandInput, CommandItem, CommandList, CommandSeparator } from "@/components/ui/command";
import { Input } from "@/components/ui/input";
import { ColorSwatches } from "./color-swatches";
import { LabelPill } from "./label-pill";
import { addLabel, nextLabelColor, removeLabel, updateLabel, type Label } from "./labels";

export function LabelPicker({
  labels, value, onPick, onLabelsChange,
}: { labels: Label[]; value: string | undefined; onPick(id: string | null): void; onLabelsChange(labels: Label[]): void }) {
  const [editing, setEditing] = useState(false);
  if (editing) return <LabelListEditor labels={labels} onChange={onLabelsChange} onDone={() => setEditing(false)} />;
  return (
    <Command>
      <CommandInput autoFocus placeholder="Find a label" />
      <CommandList>
        <CommandEmpty>No label found.</CommandEmpty>
        <CommandGroup>
          {labels.map((label) => (
            <CommandItem key={label.id} value={`${label.name} ${label.id}`} data-checked={label.id === value} onSelect={() => onPick(label.id)}>
              <LabelPill label={label} />
            </CommandItem>
          ))}
        </CommandGroup>
        <CommandSeparator />
        <CommandGroup>
          {value ? (
            <CommandItem value="clear value" onSelect={() => onPick(null)}>
              <XIcon /> Clear
            </CommandItem>
          ) : null}
          <CommandItem value="edit labels" onSelect={() => setEditing(true)}>
            <PencilIcon /> Edit labels
          </CommandItem>
        </CommandGroup>
      </CommandList>
    </Command>
  );
}

function LabelListEditor({ labels, onChange, onDone }: { labels: Label[]; onChange(labels: Label[]): void; onDone(): void }) {
  const [draft, setDraft] = useState("");
  return (
    <div className="space-y-1 p-1">
      <p className="px-1 pb-1 text-xs font-medium text-muted-foreground">Edit labels</p>
      {labels.map((label) => (
        <div key={label.id} className="flex items-center gap-1.5">
          <ColorSwatches value={label.color} onPick={(color) => onChange(updateLabel(labels, label.id, { color }))} />
          <Input
            defaultValue={label.name}
            aria-label={`Rename ${label.name}`}
            className="h-7"
            onKeyDown={(e) => {
              if (e.key === "Enter") e.currentTarget.blur();
            }}
            onBlur={(e) => {
              const name = e.currentTarget.value.trim();
              if (name && name !== label.name) onChange(updateLabel(labels, label.id, { name }));
            }}
          />
          <Button type="button" size="icon-xs" variant="ghost" aria-label={`Remove ${label.name}`} onClick={() => onChange(removeLabel(labels, label.id))}>
            <XIcon />
          </Button>
        </div>
      ))}
      <form
        onSubmit={(e) => {
          e.preventDefault();
          const name = draft.trim();
          if (!name) return;
          onChange(addLabel(labels, name, nextLabelColor(labels)));
          setDraft("");
        }}
      >
        <Input value={draft} onChange={(e) => setDraft(e.target.value)} placeholder="Add a label" aria-label="New label name" className="h-7" />
      </form>
      <Button type="button" size="sm" variant="secondary" className="w-full" onClick={onDone}>Done</Button>
    </div>
  );
}
