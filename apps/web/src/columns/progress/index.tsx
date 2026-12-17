"use client";

import type { CellProps, ColumnUi } from "../types";
import { rollupProgress } from "./rollup";

function ProgressCell({ item, ctx }: CellProps<null>) {
  const percent = rollupProgress(ctx.subitemsOf(item.id), ctx.subitemColumns);
  if (percent === null) return null;
  return (
    <div className="flex h-full w-full items-center gap-2 px-cell">
      <div role="progressbar" aria-label="Progress" aria-valuenow={percent} aria-valuemin={0} aria-valuemax={100} className="h-1.5 flex-1 overflow-hidden rounded-full bg-muted">
        <div className="h-full rounded-full" style={{ width: `${percent}%`, backgroundColor: "var(--label-green-fg)" }} />
      </div>
      <span className="w-9 text-right text-xs tabular-nums text-muted-foreground">{percent}%</span>
    </div>
  );
}

// Progress: read-only, rolled up from subitem statuses (see rollup.ts).
export const progress: ColumnUi<null> = {
  Cell: ProgressCell,
  sortValue: (_value, _column, item, ctx) => rollupProgress(ctx.subitemsOf(item.id), ctx.subitemColumns),
};
