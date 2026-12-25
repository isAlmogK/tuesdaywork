"use client";

import { Link2Icon } from "lucide-react";
import { useCallback, useState } from "react";
import { Button } from "@/components/ui/button";
import { goalBarPercent, goalCellText, goalKey } from "@/columns/goal/value";
import { solidColor } from "@/columns/shared/label-colors";
import type { Column, Item } from "@/lib/types";
import { cn } from "@/lib/utils";
import { useBoardApi } from "../board-context";
import { InlineAdd } from "../inline-add";
import { isTempId } from "../items-store";
import { openItem } from "../url-actions";
import { EditGoal, GoalDialogTrigger } from "./goal-dialog";
import { LinkChip, goalValueOf } from "./goal-parts";
import { progressColor } from "./goal-text";
import { useTargetColumn } from "./use-target-column";

/**
 * A goal's targets (its subitems, in order) in the item panel: each with its number, a 6px bar and its link chip (or
 * "Set up this target"), then "+ Add a target". The first target set up makes the board's subitem Goal
 * column when it has none.
 */
export function GoalTargets({ goal, targets }: { goal: Item; targets: Item[] }) {
  const { column: targetColumn, ensure: ensureTargetColumn } = useTargetColumn();
  const api = useBoardApi();
  // The target just added: its dialog opens once it is saved and the column exists.
  const [opening, setOpening] = useState<string | null>(null);
  const opened = useCallback(() => setOpening(null), []);

  async function addTarget(name: string) {
    const id = await api.createItem({ groupId: goal.groupId, name, parentId: goal.id });
    if (!id) return;
    if (await ensureTargetColumn()) setOpening(id);
  }

  return (
    <div className="flex flex-col gap-3">
      {targets.map((target) => (
        <TargetRow
          key={target.id}
          target={target}
          column={targetColumn}
          ensureColumn={ensureTargetColumn}
          openRequest={opening === target.id}
          onOpened={opened}
        />
      ))}
      <div className="flex h-8 items-center rounded-sm px-2 -mx-2 hover:bg-muted/60 focus-within:bg-muted/60 focus-within:ring-2 focus-within:ring-cell-focus">
        <InlineAdd label={`Add a target to ${goal.name}`} placeholder="+ Add a target" onAdd={(name) => void addTarget(name)} />
      </div>
    </div>
  );
}

function TargetRow({ target, column, ensureColumn, openRequest, onOpened }: {
  target: Item; column: Column | undefined; ensureColumn(): Promise<Column | null>; openRequest: boolean; onOpened(): void;
}) {
  const api = useBoardApi();
  const connected = goalValueOf(target, column) !== undefined;
  const progress = column && connected ? api.cellContext.goals.get(goalKey(target.id, column.id)) : undefined;
  const percent = goalBarPercent(progress && !progress.problem ? progress.ratio : null);
  const color = progressColor(progress);
  const temp = isTempId(target.id);
  return (
    <div className="flex min-w-0 flex-col gap-1.5">
      <div className="flex min-w-0 items-baseline justify-between gap-3">
        <button
          type="button"
          disabled={temp}
          className="min-w-0 truncate rounded-sm text-left text-sm outline-none hover:underline focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-60"
          onClick={() => openItem(target.id)}
        >
          {target.name}
        </button>
        {connected ? (
          <span className={cn("shrink-0 text-sm font-medium tabular-nums", progress?.problem && "font-normal text-muted-foreground")}>
            {progress ? goalCellText(progress) : "–"}
          </span>
        ) : null}
      </div>
      <div
        role="progressbar"
        aria-label={`${target.name} progress`}
        aria-valuemin={0}
        aria-valuemax={100}
        aria-valuenow={percent}
        className="h-1.5 overflow-hidden rounded-[3px] bg-muted"
      >
        <div
          className={cn("h-full rounded-[3px]", !color && "bg-muted-foreground")}
          style={{ width: `${percent}%`, ...(color ? { backgroundColor: solidColor(color) } : {}) }}
        />
      </div>
      {connected && column ? (
        <div className="flex min-w-0 items-center gap-1">
          {progress && !progress.problem ? <LinkChip progress={progress} /> : null}
          {progress?.problem ? (
            <GoalDialogTrigger item={target} column={column}>
              <Button size="xs" variant="ghost">Reconnect</Button>
            </GoalDialogTrigger>
          ) : (
            <EditGoal item={target} column={column} />
          )}
        </div>
      ) : (
        <div>
          <GoalDialogTrigger item={target} column={column} createColumn={ensureColumn} openRequest={openRequest} onOpened={onOpened}>
            <Button size="xs" variant="ghost" disabled={temp} className="-ml-2 text-muted-foreground">
              <Link2Icon /> Set up this target
            </Button>
          </GoalDialogTrigger>
        </div>
      )}
    </div>
  );
}
