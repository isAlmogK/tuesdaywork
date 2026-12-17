"use client";

import type { BoardShape } from "@tuesday/core/automation-text";
import { XIcon } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Blank, TextBlank } from "./blank";
import { decodeMailValue, encodeMailValue, mailValueOptions, valueColumns, VARIABLE_HINT } from "./options";

/**
 * "Website = {lookup.website}, Status = In Discussion": the columns an email rule fills on the item or subitem it
 * creates. One line per column, then a picker that adds the next.
 */
export function ValuesBlanks({ board, scope, label, values, error, onChange }: {
  board: BoardShape; scope: "item" | "subitem"; label: string; values: Record<string, unknown> | undefined; error?: string;
  onChange(values: Record<string, unknown> | undefined): void;
}) {
  const cols = valueColumns(board, scope);
  const current = values ?? {};
  const set = (columnId: string, value: unknown) => onChange({ ...current, [columnId]: value });
  const remove = (columnId: string) => {
    const { [columnId]: _, ...rest } = current;
    onChange(Object.keys(rest).length ? rest : undefined);
  };
  const free = cols.filter((c) => !(c.id in current));
  return (
    <span className="block w-full text-base leading-8">
      {Object.entries(current).map(([columnId, value]) => {
        const col = cols.find((c) => c.id === columnId);
        // A column deleted since the rule was saved: validation names it, and the line can be removed.
        const title = col?.title ?? "a deleted column";
        const options = col ? mailValueOptions(col, board) : null;
        const raw = col ? encodeMailValue(col, value) : "";
        const change = (v: string) => set(columnId, col ? decodeMailValue(col, v) ?? "" : "");
        return (
          <span key={columnId} className="flex flex-wrap items-baseline gap-x-1">
            <span className="text-muted-foreground">{title} =</span>
            {options
              ? <Blank label={`${label} ${title}`} value={raw} options={options} placeholder="value" missing={raw === ""} disabled={!col} onChange={change} />
              : <TextBlank label={`${label} ${title}`} wide value={raw} placeholder={col?.type === "date" ? "YYYY-MM-DD, today or {reply.follow_up}" : "value, can use {lookup.company}"} missing={raw === ""} onChange={change} />}
            <Button type="button" size="icon-xs" variant="ghost" aria-label={`Remove ${title} from ${label}`} onClick={() => remove(columnId)}><XIcon /></Button>
          </span>
        );
      })}
      {free.length > 0 ? (
        <Blank label={`${label}: set a column`} value="" options={free.map((c) => ({ value: c.id, label: c.title }))} placeholder="set a column…"
          onChange={(columnId) => set(columnId, free.find((c) => c.id === columnId)?.type === "checkbox" ? false : "")} />
      ) : null}
      {error ? <span role="alert" className="block text-xs text-destructive">{error}</span> : null}
      <span role="note" className="block text-xs text-muted-foreground">{VARIABLE_HINT}</span>
    </span>
  );
}
