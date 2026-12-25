"use client";

import { useRef, useState } from "react";
import { uiFor } from "@/columns/registry";
import { labelStyle } from "@/columns/shared/label-colors";
import { readLabels } from "@/columns/shared/labels";
import type { CellContext } from "@/columns/types";
import type { Column, Item } from "@/lib/types";

// The label editor reads only updateColumnSettings (Edit labels), which, as in My Work's rows, doesn't save here.
const NO_CTX: CellContext = {
  members: [], subitemsOf: () => [], subitemColumns: [], itemColumns: [], isDone: () => false, updateColumnSettings: async () => false,
  files: {}, uploadFiles: async () => {}, removeFile: async () => {}, docs: {}, rememberDoc: () => {}, createDoc: async () => null, goals: new Map(), saveValue: async () => null,
};
const blank = (column: Column): Item => ({
  id: "new-task", boardId: column.boardId, groupId: "", parentId: null, name: "", position: 0,
  values: {}, createdAt: "", updatedAt: "", createdBy: null, commentCount: 0,
});

/** The add row's Status or Priority chip: muted placeholder when empty, the label in its soft colour when set. It opens
 *  the column's own label picker (the table's editor), anchored to the chip; picking calls onChange. */
export function LabelChip({ column, value, placeholder, disabled, onChange }: {
  column: Column; value: string | null; placeholder: string; disabled?: boolean; onChange(next: string | null): void;
}) {
  const [open, setOpen] = useState(false);
  const button = useRef<HTMLButtonElement>(null);
  const ui = uiFor(column.type);
  const label = readLabels(column.settings).find((l) => l.id === value);
  return (
    // The editor's anchor fills the nearest positioned parent: this span, so the picker opens under the chip.
    <span className="relative inline-flex shrink-0">
      <button ref={button} type="button" disabled={disabled} aria-label={`${column.title}: ${label?.name ?? "none"}`}
        aria-haspopup="dialog" aria-expanded={open}
        style={label ? labelStyle(label.color) : undefined} data-set={label ? "" : undefined}
        className="flex h-7 max-w-40 items-center rounded-md border border-input px-2.5 text-xs text-muted-foreground outline-none hover:bg-muted focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-50 data-[set]:border-transparent pointer-coarse:h-11"
        // A click on the chip while its picker is open: Radix closes the picker once the click reaches the document.
        onClick={() => setOpen(true)}>
        <span className="truncate">{label?.name ?? placeholder}</span>
      </button>
      {open && ui?.Editor ? (
        <ui.Editor value={value ?? undefined} column={column} item={blank(column)} ctx={NO_CTX}
          onCommit={(next) => { setOpen(false); onChange(typeof next === "string" ? next : null); }}
          onCancel={() => {
            setOpen(false);
            // Esc leaves focus nowhere once the picker unmounts: give it back to the chip. A click elsewhere keeps its focus.
            requestAnimationFrame(() => { if (document.activeElement === document.body) button.current?.focus(); });
          }} />
      ) : null}
    </span>
  );
}
