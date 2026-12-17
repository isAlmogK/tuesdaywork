"use client";

import { CellText } from "../shared/cell-text";
import { numberKey } from "../shared/compare";
import { TextEditor } from "../shared/text-editor";
import type { CellProps, ColumnUi, EditorProps } from "../types";
import { formatNumber, numberSettings, parseNumber } from "./value";

function NumbersCell({ value, column }: CellProps<number>) {
  return (
    <CellText align="right" className="tabular-nums">
      {typeof value === "number" ? formatNumber(value, numberSettings(column.settings)) : null}
    </CellText>
  );
}

function NumbersEditor({ value, onCommit, onCancel }: EditorProps<number>) {
  return <TextEditor initial={value === undefined ? "" : String(value)} parse={parseNumber} onCommit={onCommit} onCancel={onCancel} inputMode="decimal" className="text-right tabular-nums" />;
}

export const numbers: ColumnUi<number> = { Cell: NumbersCell, Editor: NumbersEditor, sortValue: (value) => numberKey(value) };
