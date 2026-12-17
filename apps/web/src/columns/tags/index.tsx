"use client";

import { textKey } from "../shared/compare";
import { TextEditor } from "../shared/text-editor";
import type { CellProps, ColumnUi, EditorProps } from "../types";
import { formatTags, parseTags } from "./value";

function TagsCell({ value }: CellProps<string[]>) {
  return (
    <div className="flex h-full min-w-0 items-center gap-1 overflow-hidden px-cell">
      {(value ?? []).map((tag) => (
        <span key={tag} className="shrink-0 rounded-md bg-muted px-1.5 py-0.5 text-xs text-muted-foreground">#{tag}</span>
      ))}
    </div>
  );
}

function TagsEditor({ value, onCommit, onCancel }: EditorProps<string[]>) {
  return <TextEditor initial={formatTags(value)} parse={parseTags} onCommit={onCommit} onCancel={onCancel} placeholder="design, launch" />;
}

// Tags: free-text tags typed as a comma-separated list; sorts by the first tag.
export const tags: ColumnUi<string[]> = {
  Cell: TagsCell,
  Editor: TagsEditor,
  sortValue: (value) => textKey(value?.[0]),
};
