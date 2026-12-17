"use client";

import { TextEditor } from "../shared/text-editor";
import type { CellProps, ColumnUi, EditorProps } from "../types";
import { linkLabel, parseLink, type LinkValue } from "./value";

function LinkCell({ value }: CellProps<LinkValue>) {
  if (!value) return null;
  return (
    <div className="flex h-full min-w-0 items-center px-cell">
      <a href={value.url} target="_blank" rel="noopener noreferrer" className="truncate text-sm underline-offset-2 hover:underline" onClick={(e) => e.stopPropagation()}>
        {linkLabel(value)}
      </a>
    </div>
  );
}

function LinkEditor({ value, onCommit, onCancel }: EditorProps<LinkValue>) {
  return <TextEditor initial={value?.url ?? ""} parse={(input) => parseLink(input, value)} onCommit={onCommit} onCancel={onCancel} inputMode="url" placeholder="example.com" />;
}

export const link: ColumnUi<LinkValue> = {
  Cell: LinkCell,
  Editor: LinkEditor,
  sortValue: (value) => (value ? linkLabel(value).toLowerCase() : null),
};
