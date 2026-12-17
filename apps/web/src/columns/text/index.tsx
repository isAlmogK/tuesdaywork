"use client";

import { CellText } from "../shared/cell-text";
import { textKey } from "../shared/compare";
import { TextEditor } from "../shared/text-editor";
import type { CellProps, ColumnUi, EditorProps } from "../types";
import { parseText } from "./value";

function TextCell({ value }: CellProps<string>) {
  return <CellText title={value}>{value}</CellText>;
}

function TextCellEditor({ value, onCommit, onCancel }: EditorProps<string>) {
  return <TextEditor initial={value ?? ""} parse={parseText} onCommit={onCommit} onCancel={onCancel} />;
}

export const text: ColumnUi<string> = { Cell: TextCell, Editor: TextCellEditor, sortValue: (value) => textKey(value) };
