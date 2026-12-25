"use client";

import type { GoalValue } from "@tuesday/core";
import { Link2Icon } from "lucide-react";
import type { GoalProgress } from "@/lib/types";
import { labelStyle } from "../shared/label-colors";
import type { CellProps, ColumnUi } from "../types";
import { GoalEditor } from "./editor";
import { goalBarPercent, goalCellText, goalKey, goalSourceText, goalStatusLabel } from "./value";

/** The 6px neutral bar, with a 2px tick where a straight line says the goal should be today. */
function GoalBar({ progress }: { progress: GoalProgress }) {
  const percent = goalBarPercent(progress.ratio);
  const expected = progress.expected === null ? null : goalBarPercent(progress.expected);
  return (
    <div
      role="progressbar" aria-label="Goal progress" aria-valuenow={percent} aria-valuemin={0} aria-valuemax={100}
      className="relative h-1.5 min-w-10 max-w-32 flex-1 rounded-[3px] bg-muted"
    >
      <div className="h-full rounded-[3px] bg-muted-foreground" style={{ width: `${percent}%` }} />
      {expected === null ? null : (
        <div aria-hidden className="absolute -top-0.5 h-2.5 w-0.5 rounded-[1px] bg-foreground" style={{ left: `calc(${expected}% - 1px)` }} />
      )}
    </div>
  );
}

export function GoalCell({ value, column, item, ctx }: CellProps<GoalValue>) {
  if (!value) {
    return (
      <div className="flex h-full w-full min-w-0 items-center gap-1 px-cell text-xs text-muted-foreground">
        <Link2Icon aria-hidden className="size-3.5 shrink-0" />
        <span className="min-w-0 truncate">Connect a board</span>
      </div>
    );
  }
  const progress = ctx.goals.get(goalKey(item.id, column.id));
  // Between a save and the next goals.progress answer (or a value core can't read): no numbers yet.
  if (!progress) return <div className="flex h-full min-w-0 items-center px-cell text-xs text-muted-foreground" title="Working out progress">–</div>;
  const source = goalSourceText(progress) || undefined;
  if (progress.problem) {
    return <div className="flex h-full min-w-0 items-center truncate px-cell text-xs text-muted-foreground" title={source}>{goalCellText(progress)}</div>;
  }
  const status = goalStatusLabel(progress.status);
  return (
    <div className="flex h-full w-full min-w-0 items-center gap-2 px-cell" title={source}>
      <GoalBar progress={progress} />
      <span className="shrink-0 text-sm tabular-nums">{goalCellText(progress)}</span>
      {status ? (
        <span className="ml-auto inline-block h-6 shrink-0 rounded-sm px-2 text-xs font-medium leading-6" style={labelStyle(status.color)}>{status.text}</span>
      ) : null}
    </div>
  );
}

// Goal: how a goal is measured; goals.progress works out the numbers. Sorts by how far along it is, empty last.
export const goal: ColumnUi<GoalValue> = {
  Cell: GoalCell,
  Editor: GoalEditor,
  sortValue: (value, column, item, ctx) => (value ? (ctx.goals.get(goalKey(item.id, column.id))?.ratio ?? null) : null),
};
