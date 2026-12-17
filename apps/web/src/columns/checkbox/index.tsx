"use client";

import { Checkbox } from "@/components/ui/checkbox";
import type { CellProps, ColumnUi } from "../types";

function CheckboxCell({ value }: CellProps<boolean>) {
  return (
    <div className="flex h-full w-full items-center justify-center">
      <Checkbox checked={value === true} tabIndex={-1} aria-label={value === true ? "Checked" : "Not checked"} className="pointer-events-none" />
    </div>
  );
}

// Checkbox: no editor; clicking the cell or pressing Enter toggles it.
export const checkbox: ColumnUi<boolean> = {
  Cell: CheckboxCell,
  toggle: (value) => value !== true,
  sortValue: (value) => (value === true ? 0 : 1),
};
