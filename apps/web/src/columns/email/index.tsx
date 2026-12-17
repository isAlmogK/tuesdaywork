"use client";

import { textKey } from "../shared/compare";
import { TextEditor } from "../shared/text-editor";
import type { CellProps, ColumnUi, EditorProps } from "../types";
import { parseEmail } from "./value";

function EmailCell({ value }: CellProps<string>) {
  if (!value) return null;
  return (
    <div className="flex h-full min-w-0 items-center px-cell">
      <a href={`mailto:${value}`} className="truncate text-sm underline-offset-2 hover:underline" onClick={(e) => e.stopPropagation()}>{value}</a>
    </div>
  );
}

function EmailEditor({ value, onCommit, onCancel }: EditorProps<string>) {
  return <TextEditor initial={value ?? ""} parse={parseEmail} onCommit={onCommit} onCancel={onCancel} inputMode="email" placeholder="name@example.com" />;
}

export const email: ColumnUi<string> = { Cell: EmailCell, Editor: EmailEditor, sortValue: (value) => textKey(value) };
