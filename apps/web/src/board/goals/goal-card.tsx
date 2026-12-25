"use client";

import { ArrowUpRightIcon, PlusIcon } from "lucide-react";
import Link from "next/link";
import type { ReactNode } from "react";
import { Button } from "@/components/ui/button";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { goalCellText, goalKey, goalSourceText } from "@/columns/goal/value";
import { PeopleAvatars, PersonAvatar } from "@/columns/people/avatars";
import { displayName } from "@/columns/people/value";
import { labelStyle } from "@/columns/shared/label-colors";
import type { Column, GoalProgress, Item } from "@/lib/types";
import { cn } from "@/lib/utils";
import { useBoardApi } from "../board-context";
import { isTempId } from "../items-store";
import { DuePick } from "./due-pick";
import { GoalBar } from "./goal-bar";
import { EditGoal, GoalDialogTrigger } from "./goal-dialog";
import { DueLine, GoalName, StatusPill, goalValueOf } from "./goal-parts";
import { cardNumber, goalMark, nextTarget, paceText, progressColor } from "./goal-text";

export interface GoalCardProps {
  item: Item;
  /** The board's first item Goal column: where this goal's value is. */
  column: Column;
  /** The board's first subitem Goal column (its targets' values), if any. */
  targetColumn: Column | undefined;
  targets: Item[];
  /** The first People column among the visible columns: its people are the goal's owners. */
  people: Column | undefined;
  /** The first Date column among the visible columns: where "+ Due date" saves. */
  date: Column | undefined;
}

/** Above the name's stretched click area, so the card's own buttons and links still work. */
const ABOVE = "relative z-[1]";
/** 44px to a finger, without moving the lines around it. */
const HIT = "pointer-coarse:after:absolute pointer-coarse:after:-inset-y-2.5 pointer-coarse:after:inset-x-0";

/**
 * A goal on the Goals view. Every card has the same height and the same lines, whatever it knows: the name and status;
 * the number, its bar and pace; the next target or where the number comes from; the owner and due date. What is missing
 * is a small button in its own place, never another line. A click anywhere opens the goal, with its targets.
 */
export function GoalCard({ item, column, targetColumn, targets, people, date }: GoalCardProps) {
  const api = useBoardApi();
  const value = goalValueOf(item, column);
  const progress = value ? api.cellContext.goals.get(goalKey(item.id, column.id)) : undefined;
  const byTargets = (progress?.kind ?? value?.measure.kind) === "targets";
  const { figure, rest } = cardNumber(progress);
  const pace = paceText(progress);
  const isDone = (id: string) => (targetColumn ? api.cellContext.goals.get(goalKey(id, targetColumn.id))?.done === true : false);
  const next = byTargets ? nextTarget(targets, isDone) : null;
  const connect = (words: string) => (
    <GoalDialogTrigger item={item} column={column}>
      <Button size="xs" variant="outline" disabled={isTempId(item.id)} className={cn(ABOVE, HIT, "shrink-0")}>{words}</Button>
    </GoalDialogTrigger>
  );
  return (
    <article aria-label={item.name} className={cn("relative flex h-58 min-w-0 flex-col rounded-lg border bg-card p-4 transition-colors duration-100 hover:border-foreground/25", !value && "border-dashed")}>
      <div className="flex min-w-0 items-start gap-2">
        <GoalName item={item} className="min-w-0 flex-1 after:absolute after:inset-0 after:rounded-lg focus-visible:ring-0 focus-visible:after:ring-2 focus-visible:after:ring-ring" />
        {value ? <StatusPill progress={progress} /> : (
          <span className="inline-block h-6 shrink-0 rounded-sm px-2 text-xs leading-6 font-medium" style={labelStyle("gray")}>Not set up</span>
        )}
      </div>
      {/* Pushed down, so a name on one line and one on two leave everything below it in the same place. */}
      <div className="mt-auto flex min-w-0 flex-col">
        <div className="flex h-8 min-w-0 items-center justify-between gap-2">
          {value ? (
            <p className="min-w-0 truncate tabular-nums">
              {/* Words ("Done", "No targets yet") are quieter than a number. */}
              <span className={/\d/.test(figure) ? "text-2xl font-semibold" : "text-base font-medium"}>{figure}</span>
              {rest ? <span className="text-sm text-muted-foreground"> {rest}</span> : null}
            </p>
          ) : <p className="min-w-0 truncate text-sm text-muted-foreground">Say how it&apos;s measured</p>}
          {!value ? connect("Finish setup") : progress?.problem ? connect("Reconnect") : <span className={ABOVE}><EditGoal item={item} column={column} /></span>}
        </div>
        <div className="mt-2 mb-1.5">
          <GoalBar label={`${item.name} progress`} ratio={value ? barRatio(progress) : null} color={progressColor(progress)} mark={goalMark(progress)} />
        </div>
        <p className="h-5 truncate text-xs leading-5 text-muted-foreground tabular-nums">{pace}</p>
        <Line>
          {progress?.problem ? goalCellText(progress)
            : next ? `Next: ${next}`
            : byTargets ? (targets.length === 0 ? "Open the goal to add its targets" : "Every target is done")
            : progress ? <Source progress={progress} /> : null}
        </Line>
      </div>
      <Footer item={item} people={people} date={date} progress={progress} />
    </article>
  );
}

/** One thing that is done or not fills its bar only when it is done. */
const barRatio = (p: GoalProgress | undefined) => (!p || p.problem ? null : p.done ? 1 : p.kind === "item" ? 0 : p.ratio);

const Line = ({ children }: { children: ReactNode }) => <div className="h-5 min-w-0 truncate text-xs leading-5 text-muted-foreground">{children}</div>;

/** Where the number comes from, as a link to its board when it has one. */
function Source({ progress }: { progress: GoalProgress }) {
  const text = goalSourceText(progress);
  const { boardId, boardName } = progress.source;
  if (!boardId) return text;
  return (
    <Link href={`/boards/${boardId}`} aria-label={`Open ${boardName ?? "the board"}`} title={text}
      className={cn(ABOVE, "inline-flex max-w-full items-center gap-0.5 rounded-sm outline-none hover:text-foreground hover:underline focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset")}>
      <span className="truncate">{text}</span>
      <ArrowUpRightIcon className="size-3 shrink-0" aria-hidden />
    </Link>
  );
}

const ADD = cn(ABOVE, HIT, "h-7 shrink-0 text-muted-foreground");

/** The last line, under a hairline: the owner or "+ Owner", the due date or "+ Due date". Always there, so cards match. */
function Footer({ item, people, date, progress }: { item: Item; people: Column | undefined; date: Column | undefined; progress: GoalProgress | undefined }) {
  const api = useBoardApi();
  const ids = people ? (item.values[people.id] as string[] | null | undefined) ?? [] : [];
  const owners = ids.map((id) => api.members.find((m) => m.userId === id)).filter((m) => m !== undefined);
  const own = date ? (item.values[date.id] as { date?: string } | null | undefined)?.date : undefined;
  const due = progress?.due ?? own ?? null;
  const [only] = owners;
  const temp = isTempId(item.id);
  return (
    <div className="mt-3 flex h-10 min-w-0 shrink-0 items-end justify-between gap-2 border-t">
      {owners.length === 1 && only ? (
        <span className="flex h-7 min-w-0 items-center gap-1.5">
          <PersonAvatar member={only} aria-hidden />
          <span className="truncate text-xs">{displayName(only)}</span>
        </span>
      ) : owners.length > 1 ? (
        <span className="flex h-7 items-center"><PeopleAvatars ids={ids} members={api.members} /></span>
      ) : people ? (
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <Button size="xs" variant="ghost" disabled={temp} className={cn(ADD, "-ml-2")}><PlusIcon aria-hidden />Owner</Button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="start" className="max-h-72 overflow-y-auto">
            {api.members.map((m) => (
              <DropdownMenuItem key={m.userId} onSelect={() => api.updateItem(item.id, { values: { [people.id]: [m.userId] } })}>
                <PersonAvatar member={m} aria-hidden />{displayName(m)}
              </DropdownMenuItem>
            ))}
          </DropdownMenuContent>
        </DropdownMenu>
      ) : <span />}
      {due ? (
        <span className="flex h-7 items-center"><DueLine due={due} overdue={progress?.status === "overdue"} /></span>
      ) : date && !progress?.done && progress?.status !== "dropped" ? (
        <DuePick
          value="" empty="Due date" icon={PlusIcon} size="xs" variant="ghost" className={cn(ADD, "-mr-2")} disabled={temp}
          onChange={(day) => { if (day) api.updateItem(item.id, { values: { [date.id]: { date: day } } }); }}
        />
      ) : null}
    </div>
  );
}
