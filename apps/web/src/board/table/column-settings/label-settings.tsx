"use client";

import { DragDropProvider } from "@dnd-kit/react";
import { isSortableOperation, useSortable } from "@dnd-kit/react/sortable";
import { GripVerticalIcon, XIcon } from "lucide-react";
import { useId, useState } from "react";
import { ColorSwatches } from "@/columns/shared/color-swatches";
import {
  addLabel, chosenHoldIds, moveLabelTo, nextLabelColor, readLabels, removeLabel, toggleId, updateLabel, withDoneLabels,
  withHoldLabels, withLabels, type Label,
} from "@/columns/shared/labels";
import { doneLabelIds } from "@/columns/shared/done";
import { solidColor } from "@/columns/shared/label-colors";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import { Label as FieldLabel } from "@/components/ui/label";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import type { Column } from "@/lib/types";
import { cn } from "@/lib/utils";
import { SettingsSection } from "./fields";

/**
 * Labels (Status, Priority) or options (Dropdown): drag a row by its handle to reorder. With the keyboard, focus the
 * handle, Space to pick it up, arrows to move, Space to drop, Escape to cancel (dnd-kit's keyboard sensor).
 * onDragging tells the dialog a drag is on, so Escape cancels the drag instead of closing the dialog.
 * withDone (Status, Priority) adds the Done section: which labels count as done. withHold (status only) adds the On hold
 * section: which labels My Work lists under On hold. A done label can't also be on hold (the done rule wins), so it
 * shows disabled there.
 */
export function LabelSettings({ column, settingsKey, withDone, withHold = false, onChange, onDragging }: {
  column: Column; settingsKey: "labels" | "options"; withDone: boolean; withHold?: boolean; onChange(settings: Record<string, unknown>): void;
  onDragging?(dragging: boolean): void;
}) {
  const labels = readLabels(column.settings, settingsKey);
  const [draft, setDraft] = useState("");
  const noun = settingsKey === "labels" ? "label" : "option";
  const setLabels = (next: Label[]) => onChange(withLabels(column.settings, next, settingsKey));
  const done = [...doneLabelIds(column)];

  return (
    <>
      <SettingsSection title={settingsKey === "labels" ? "Labels" : "Options"}>
        <DragDropProvider
          onDragStart={() => onDragging?.(true)}
          onDragEnd={(event) => {
            onDragging?.(false);
            if (event.canceled || !isSortableOperation(event.operation) || !event.operation.source) return;
            const { initialIndex, index } = event.operation.source;
            if (initialIndex !== index) setLabels(moveLabelTo(labels, initialIndex, index));
          }}
        >
          <ul className="space-y-1.5">
            {labels.map((label, index) => (
              <LabelRow
                key={label.id}
                label={label}
                index={index}
                onRename={(name) => setLabels(updateLabel(labels, label.id, { name }))}
                onColor={(color) => setLabels(updateLabel(labels, label.id, { color }))}
                onRemove={() => setLabels(removeLabel(labels, label.id))}
              />
            ))}
          </ul>
        </DragDropProvider>
        <form
          onSubmit={(e) => {
            e.preventDefault();
            const name = draft.trim();
            if (!name) return;
            setLabels(addLabel(labels, name, nextLabelColor(labels)));
            setDraft("");
          }}
        >
          <Input value={draft} onChange={(e) => setDraft(e.target.value)} placeholder={`Add a ${noun}`} aria-label={`New ${noun} name`} className="h-8" />
        </form>
      </SettingsSection>
      {withDone && labels.length ? (
        <SettingsSection title="Done">
          <LabelChecklist title="Counts as done" labels={labels} checked={done}
            onChange={(ids) => onChange(withDoneLabels(column.settings, ids))} />
          <p className="text-xs text-muted-foreground">Used for progress and for overdue dates.</p>
        </SettingsSection>
      ) : null}
      {withHold && labels.length ? (
        <SettingsSection title="On hold">
          <LabelChecklist title="Counts as on hold" labels={labels}
            checked={chosenHoldIds(column.settings).filter((id) => !done.includes(id))}
            disabled={withDone ? done : []} disabledTitle="Already counts as done"
            onChange={(ids) => onChange(withHoldLabels(column.settings, ids))} />
          <p className="text-xs text-muted-foreground">Items with these statuses leave Focus and the date sections in My Work.</p>
        </SettingsSection>
      ) : null}
    </>
  );
}

/** One checkbox per label (colour dot and name). Disabled labels show unchecked, with disabledTitle as their title. */
function LabelChecklist({ title, labels, checked, disabled = [], disabledTitle, onChange }: {
  title: string; labels: Label[]; checked: string[]; disabled?: string[]; disabledTitle?: string; onChange(ids: string[]): void;
}) {
  const id = useId();
  return (
    <div role="group" aria-labelledby={id} className="space-y-1.5">
      <p id={id} className="text-sm">{title}</p>
      {labels.map((label) => {
        const off = disabled.includes(label.id);
        return (
          <div key={label.id} title={off ? disabledTitle : undefined} className="flex items-center gap-2 pointer-coarse:min-h-11">
            <Checkbox id={`${id}-${label.id}`} checked={!off && checked.includes(label.id)} disabled={off}
              onCheckedChange={() => onChange(toggleId(checked, label.id))} />
            <FieldLabel htmlFor={`${id}-${label.id}`} className="font-normal">
              <span aria-hidden className="size-2 shrink-0 rounded-full" style={{ backgroundColor: solidColor(label.color) }} />
              {label.name}
            </FieldLabel>
          </div>
        );
      })}
    </div>
  );
}

function LabelRow({ label, index, onRename, onColor, onRemove }: {
  label: Label; index: number; onRename(name: string): void; onColor(color: string): void; onRemove(): void;
}) {
  const { ref, handleRef, isDragging } = useSortable({ id: label.id, index });
  return (
    <li ref={ref} className={cn("flex items-center gap-1.5", isDragging && "opacity-60")}>
      <Tooltip>
        <TooltipTrigger asChild>
          <button
            ref={handleRef}
            type="button"
            aria-label={`Reorder ${label.name}`}
            className="flex size-6 shrink-0 cursor-grab items-center justify-center rounded-sm text-muted-foreground outline-none hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring pointer-coarse:size-11"
          >
            <GripVerticalIcon className="size-4" />
          </button>
        </TooltipTrigger>
        <TooltipContent>Drag to reorder</TooltipContent>
      </Tooltip>
      <ColorSwatches value={label.color} onPick={onColor} />
      <Input
        defaultValue={label.name}
        aria-label={`Rename ${label.name}`}
        className="h-8"
        onKeyDown={(e) => { if (e.key === "Enter") e.currentTarget.blur(); }}
        onBlur={(e) => {
          const name = e.currentTarget.value.trim();
          if (name && name !== label.name) onRename(name);
        }}
      />
      <Button type="button" size="icon-xs" variant="ghost" aria-label={`Remove ${label.name}`} onClick={onRemove}>
        <XIcon />
      </Button>
    </li>
  );
}
