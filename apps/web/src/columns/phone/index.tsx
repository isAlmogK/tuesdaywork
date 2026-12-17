"use client";

import { textKey } from "../shared/compare";
import { TextEditor } from "../shared/text-editor";
import type { CellProps, ColumnUi, EditorProps } from "../types";
import { parsePhone, telHref } from "./value";

function PhoneCell({ value }: CellProps<string>) {
  if (!value) return null;
  return (
    <div className="flex h-full min-w-0 items-center px-cell">
      <a href={telHref(value)} className="truncate text-sm tabular-nums underline-offset-2 hover:underline" onClick={(e) => e.stopPropagation()}>{value}</a>
    </div>
  );
}

function PhoneEditor({ value, onCommit, onCancel }: EditorProps<string>) {
  return <TextEditor initial={value ?? ""} parse={parsePhone} onCommit={onCommit} onCancel={onCancel} inputMode="tel" placeholder="+1 555 010 2000" />;
}

export const phone: ColumnUi<string> = { Cell: PhoneCell, Editor: PhoneEditor, sortValue: (value) => textKey(value) };
