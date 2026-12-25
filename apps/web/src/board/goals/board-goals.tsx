"use client";

import { ChevronDownIcon, TargetIcon } from "lucide-react";
import Link from "next/link";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import { solidColor } from "@/columns/shared/label-colors";
import type { BoardGoal } from "@/lib/types";
import { cn } from "@/lib/utils";
import { boardGoalColor, boardGoalHref, boardGoalLabel, boardGoalPercent, boardGoalShare, boardGoalsCount } from "./board-goals-text";

const SIZE = 16;
const STROKE = 2.5;
const RADIUS = (SIZE - STROKE) / 2;
const CIRCUMFERENCE = 2 * Math.PI * RADIUS;

const CHIP = "inline-flex h-6 min-w-0 shrink items-center gap-1.5 rounded-sm border px-2 text-xs transition-colors duration-100 outline-none hover:bg-accent focus-visible:ring-2 focus-visible:ring-ring";

/** A counting goal's 16px ring: a `muted` track and the filled share in the goal's status colour (none: `muted-foreground`). */
function SmallRing({ goal }: { goal: BoardGoal }) {
  const name = boardGoalColor(goal);
  const share = boardGoalShare(goal);
  return (
    <svg viewBox={`0 0 ${SIZE} ${SIZE}`} className="size-4 shrink-0 -rotate-90" aria-hidden>
      <circle cx={SIZE / 2} cy={SIZE / 2} r={RADIUS} fill="none" stroke="var(--muted)" strokeWidth={STROKE} />
      {share > 0 ? (
        <circle
          cx={SIZE / 2}
          cy={SIZE / 2}
          r={RADIUS}
          fill="none"
          stroke={name ? solidColor(name) : "var(--muted-foreground)"}
          strokeWidth={STROKE}
          strokeLinecap="round"
          strokeDasharray={CIRCUMFERENCE}
          strokeDashoffset={CIRCUMFERENCE * (1 - share)}
        />
      ) : null}
    </svg>
  );
}

/**
 * The goals that count this board (goals.forBoard), beside the board's name. One goal: a chip with its ring, name and
 * percent that opens the goal on its board. Several: "3 goals", which lists them. None: nothing.
 */
export function BoardGoals({ goals }: { goals: BoardGoal[] }) {
  if (goals.length === 0) return null;
  if (goals.length === 1) {
    const goal = goals[0]!;
    const percent = boardGoalPercent(goal);
    return (
      <Tooltip>
        <TooltipTrigger asChild>
          <Link href={boardGoalHref(goal)} aria-label={boardGoalLabel(goal)} className={cn(CHIP, "max-w-56 pl-1")}>
            <SmallRing goal={goal} />
            {/* On a phone the header has no room for the goal's name: the ring and percent stay, the label names it. */}
            <span className="truncate max-sm:hidden">{goal.name}</span>
            {percent ? <span className="shrink-0 tabular-nums text-muted-foreground">{percent}</span> : null}
          </Link>
        </TooltipTrigger>
        <TooltipContent>This board counts toward a goal on {goal.boardName}</TooltipContent>
      </Tooltip>
    );
  }
  return (
    <Popover>
      <PopoverTrigger asChild>
        <button type="button" aria-label={`This board counts toward ${boardGoalsCount(goals.length)}`} className={cn(CHIP, "shrink-0")}>
          <TargetIcon className="size-3.5 text-muted-foreground" aria-hidden />
          {boardGoalsCount(goals.length)}
          <ChevronDownIcon className="size-3 text-muted-foreground" aria-hidden />
        </button>
      </PopoverTrigger>
      <PopoverContent align="start" className="w-72 p-1">
        <p className="px-2 py-1.5 text-xs text-muted-foreground">This board counts toward</p>
        <ul>
          {goals.map((goal) => {
            const percent = boardGoalPercent(goal);
            return (
              <li key={`${goal.boardId}:${goal.itemId}`}>
                <Link
                  href={boardGoalHref(goal)}
                  className="flex items-center gap-2 rounded-md px-2 py-1.5 text-sm outline-none transition-colors duration-100 hover:bg-accent focus-visible:ring-2 focus-visible:ring-ring"
                >
                  <SmallRing goal={goal} />
                  <span className="min-w-0 flex-1">
                    <span className="block truncate">{goal.name}</span>
                    <span className="block truncate text-xs text-muted-foreground">{goal.boardName}</span>
                  </span>
                  {percent ? <span className="shrink-0 text-xs tabular-nums text-muted-foreground">{percent}</span> : null}
                </Link>
              </li>
            );
          })}
        </ul>
      </PopoverContent>
    </Popover>
  );
}
