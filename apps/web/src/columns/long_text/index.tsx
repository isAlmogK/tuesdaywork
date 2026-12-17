"use client";

import { useState } from "react";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import { CellText } from "../shared/cell-text";
import { textKey } from "../shared/compare";
import { PopoverEditor } from "../shared/popover-editor";
import type { CellProps, ColumnUi, EditorProps } from "../types";
import { firstLine, parseLongText } from "./value";

function LongTextCell({ value }: CellProps<string>) {
  return <CellText title={value}>{firstLine(value)}</CellText>;
}

function LongTextEditor({ value, onCommit, onCancel }: EditorProps<string>) {
  const [draft, setDraft] = useState(value ?? "");
  const save = () => {
    const result = parseLongText(draft);
    if (result.ok) onCommit(result.value);
  };
  return (
    <PopoverEditor className="w-96 p-2" onClose={(cancelled) => (cancelled ? onCancel() : save())}>
      <Textarea
        autoFocus
        rows={8}
        value={draft}
        aria-label="Long text"
        onChange={(e) => setDraft(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === "Enter" && (e.metaKey || e.ctrlKey)) {
            e.preventDefault();
            save();
          }
        }}
      />
      <div className="mt-2 flex items-center justify-between text-xs text-muted-foreground">
        <span>⌘ Enter saves · Esc cancels</span>
        <Button size="xs" onClick={save}>Save</Button>
      </div>
    </PopoverEditor>
  );
}

export const longText: ColumnUi<string> = { Cell: LongTextCell, Editor: LongTextEditor, sortValue: (value) => textKey(value) };
