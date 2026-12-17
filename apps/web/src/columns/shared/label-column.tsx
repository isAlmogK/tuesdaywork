"use client";

import { useState } from "react";
import { cn } from "@/lib/utils";
import type { CellProps, ColumnUi, EditorProps } from "../types";
import { labelStyle, solidLabelStyle } from "./label-colors";
import { LabelPicker } from "./label-picker";
import { labelRank, readLabels, withLabels } from "./labels";
import { PopoverEditor } from "./popover-editor";
import { isPriorityLike } from "./priority-like";

/** True from the render where `id` changes (not on mount), so a changed cell can animate and a scrolled-in one doesn't.
 *  Set during render, not in an effect, so the new fill never paints whole for a frame before the sweep starts. */
function useJustChanged(id: string | undefined): boolean {
  const [previous, setPrevious] = useState(id);
  const [changed, setChanged] = useState(false);
  if (previous !== id) {
    setPrevious(id);
    setChanged(true);
  }
  return changed;
}

// Status fills the whole cell with the label's solid tone, like monday. Priority is the soft tint, so Status is the
// one loud column. A changed value wipes in from the left (the fill is keyed by label, so each change replays it). An
// empty cell stays blank.
function LabelCell({ value, column }: CellProps<string>) {
  const label = readLabels(column.settings).find((l) => l.id === value);
  const swept = useJustChanged(label?.id);
  if (!label) return <div className="h-full w-full transition-colors duration-100 hover:bg-muted" />;
  const tone = isPriorityLike(column) ? labelStyle(label.color) : solidLabelStyle(label.color);
  return (
    <div className="relative flex h-full w-full min-w-0 items-center justify-center overflow-hidden px-cell text-sm font-medium" style={{ color: tone.color }} title={label.name}>
      <span key={label.id} aria-hidden className={cn("absolute inset-0 origin-left", swept && "label-sweep")} style={{ backgroundColor: tone.backgroundColor }} />
      <span className="relative truncate">{label.name}</span>
    </div>
  );
}

function LabelEditor({ value, column, ctx, onCommit, onCancel }: EditorProps<string>) {
  return (
    <PopoverEditor onClose={() => onCancel()}>
      <LabelPicker
        labels={readLabels(column.settings)}
        value={value}
        onPick={onCommit}
        onLabelsChange={(labels) => void ctx.updateColumnSettings(column.id, withLabels(column.settings, labels))}
      />
    </PopoverEditor>
  );
}

/** Shared by status and priority: a label id from settings.labels; sorts by label order. */
export const labelColumn: ColumnUi<string> = {
  Cell: LabelCell,
  Editor: LabelEditor,
  sortValue: (value, column) => labelRank(readLabels(column.settings), value),
};
