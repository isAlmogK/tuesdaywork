"use client";

import type { GoalValue } from "@tuesday/core";
import { ArrowUpRightIcon, Link2Icon } from "lucide-react";
import Link from "next/link";
import { formatDateValue } from "@/columns/date/value";
import { goalSourceText, goalStatusLabel } from "@/columns/goal/value";
import { labelStyle } from "@/columns/shared/label-colors";
import type { Column, GoalProgress, Item } from "@/lib/types";
import { cn } from "@/lib/utils";
import { isTempId } from "../items-store";
import { openItem } from "../url-actions";

/** A card's Goal value, or undefined when it isn't set up (no column yet, or nothing saved in it). */
export function goalValueOf(item: Item, column: Column | undefined): GoalValue | undefined {
  return column ? (item.values[column.id] as GoalValue | null | undefined) ?? undefined : undefined;
}

const CHIP = "inline-flex h-6 max-w-full min-w-0 items-center gap-1 rounded-sm border px-2 text-xs";

/**
 * Where the number comes from: an outline pill that links to the source board ("Open Customers"), or a plain muted
 * line for a number you update, own steps and own targets, which have nowhere to go.
 */
export function LinkChip({ progress }: { progress: Pick<GoalProgress, "kind" | "source"> }) {
  const text = goalSourceText(progress);
  const { boardId, boardName } = progress.source;
  if (!boardId) return <p className="truncate text-xs text-muted-foreground">{text}</p>;
  return (
    <Link
      href={`/boards/${boardId}`}
      aria-label={`Open ${boardName ?? "the board"}`}
      className={cn(CHIP, "transition-colors duration-100 outline-none hover:bg-accent focus-visible:ring-2 focus-visible:ring-ring")}
    >
      <Link2Icon className="size-3.5 shrink-0 text-muted-foreground" aria-hidden />
      <span className="truncate">{text}</span>
      <ArrowUpRightIcon className="size-3.5 shrink-0 text-muted-foreground" aria-hidden />
    </Link>
  );
}

/** The goal's status as the soft pill, or nothing without a status. */
export function StatusPill({ progress }: { progress: GoalProgress | undefined }) {
  const status = goalStatusLabel(progress?.status ?? null);
  if (!status) return null;
  return (
    <span className="inline-block h-6 shrink-0 rounded-sm px-2 text-xs leading-6 font-medium" style={labelStyle(status.color)}>
      {status.text}
    </span>
  );
}

/** "Due Jan 31" in muted text, red when the goal is overdue (like an overdue date cell). */
export function DueLine({ due, overdue }: { due: string; overdue: boolean }) {
  return (
    <p className={cn("shrink-0 text-xs whitespace-nowrap tabular-nums", overdue ? "font-medium text-destructive" : "text-muted-foreground")}>
      Due {formatDateValue({ date: due }, new Date(), false)}
    </p>
  );
}

/** The goal's name: a button that opens its item. */
export function GoalName({ item, className }: { item: Item; className?: string }) {
  return (
    <button
      type="button"
      disabled={isTempId(item.id)}
      className={cn("line-clamp-2 rounded-sm text-left text-sm font-medium break-words outline-none hover:underline focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-60", className)}
      onClick={() => openItem(item.id)}
    >
      {item.name}
    </button>
  );
}
