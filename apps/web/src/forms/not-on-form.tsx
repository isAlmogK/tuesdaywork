"use client";

import { Button } from "@/components/ui/button";
import { useBuilder } from "./builder-context";
import { columnIcon } from "./column-icons";
import { addAllColumns, addColumnQuestion, askableColumns } from "./draft";

/** Below the canvas: the board's allowed columns that aren't questions. */
export function NotOnForm() {
  const b = useBuilder();
  const cols = askableColumns(b.content, b.columns);
  if (cols.length === 0) return null;
  return (
    <section aria-label="Not on the form" className="mt-6 rounded-lg border border-dashed p-4" onClick={(e) => e.stopPropagation()}>
      <div className="flex items-center justify-between">
        <h3 className="text-sm font-medium text-muted-foreground">Not on the form</h3>
        <Button size="xs" variant="ghost" disabled={b.readOnly} onClick={() => b.edit(addAllColumns(b.content, cols))}>Add all</Button>
      </div>
      <ul className="mt-2 space-y-1">
        {cols.map((c) => {
          const Icon = columnIcon(c.type);
          return (
            <li key={c.id} className="flex items-center gap-2 text-sm">
              <Icon className="size-4 text-muted-foreground" />
              <span className="min-w-0 flex-1 truncate">{c.title}</span>
              <Button size="xs" variant="outline" aria-label={`Add ${c.title}`} disabled={b.readOnly} onClick={() => b.edit(addColumnQuestion(b.content, c))}>Add</Button>
            </li>
          );
        })}
      </ul>
    </section>
  );
}
