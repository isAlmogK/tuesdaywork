"use client";

import { StarIcon } from "lucide-react";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import { numberKey } from "../shared/compare";
import { PopoverEditor } from "../shared/popover-editor";
import type { CellProps, ColumnUi, EditorProps } from "../types";
import { ratingFromKey, ratingMax } from "./value";

const filled = "fill-[var(--label-yellow-fg)] text-[var(--label-yellow-fg)]";
const stars = (max: number) => Array.from({ length: max }, (_, i) => i + 1);

function RatingCell({ value, column }: CellProps<number>) {
  if (typeof value !== "number" || value <= 0) return null;
  const max = ratingMax(column.settings);
  return (
    <div className="flex h-full items-center px-cell" aria-label={`${value} of ${max} stars`}>
      {stars(max).map((n) => (
        <StarIcon key={n} className={cn("size-3.5 shrink-0", n <= value ? filled : "text-muted-foreground/40")} />
      ))}
    </div>
  );
}

function RatingEditor({ value, column, onCommit, onCancel }: EditorProps<number>) {
  const max = ratingMax(column.settings);
  return (
    <PopoverEditor className="w-auto p-1" onClose={() => onCancel()}>
      <div
        className="flex items-center gap-0.5"
        onKeyDown={(e) => {
          const rating = ratingFromKey(e.key, max);
          if (rating === undefined) return;
          e.preventDefault();
          onCommit(rating);
        }}
      >
        {stars(max).map((n) => (
          <Button key={n} size="icon-sm" variant="ghost" autoFocus={n === Math.max(1, value ?? 1)} aria-label={`${n} ${n === 1 ? "star" : "stars"}`} onClick={() => onCommit(n)}>
            <StarIcon className={cn(n <= (value ?? 0) && filled)} />
          </Button>
        ))}
        <Button size="xs" variant="ghost" onClick={() => onCommit(null)}>Clear</Button>
      </div>
    </PopoverEditor>
  );
}

export const rating: ColumnUi<number> = { Cell: RatingCell, Editor: RatingEditor, sortValue: (value) => numberKey(value) };
