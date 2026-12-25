"use client";

import { AlarmClockIcon, CheckIcon, CircleCheckIcon, CircleIcon, ExternalLinkIcon, FlagIcon, ListPlusIcon } from "lucide-react";
import Link from "next/link";
import type { MouseEvent } from "react";
import { toast } from "sonner";
import { openItem } from "@/board/url-actions";
import { accentColor, solidColor } from "@/columns/shared/label-colors";
import type { CellContext } from "@/columns/types";
import { TeamTag } from "@/components/team-tag";
import { Button } from "@/components/ui/button";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import { authClient } from "@/lib/auth-client";
import type { Column } from "@/lib/types";
import { cn } from "@/lib/utils";
import { missingColumnText } from "./missing-column";
import { MyWorkCell } from "./my-work-cell";
import { priorityFlag } from "./priority-flag";
import { SnoozeMenu } from "./snooze-menu";
import type { MyWorkItem } from "./types";
import type { MyWorkApi } from "./use-my-work";

export const itemHref = (i: MyWorkItem) => `/boards/${i.boardId}?item=${i.id}`;

/** Another team's board opens only as that team: switch the active team first, then load the page. */
export async function openAsTeam(e: MouseEvent, team: { teamId: string; teamName: string }, href: string) {
  e.preventDefault();
  const { error } = await authClient.organization.setActive({ organizationId: team.teamId });
  if (error) return void toast.error(`Couldn't switch to ${team.teamName}. Try again.`);
  window.location.assign(href);
}

/**
 * The columns of a row and of its section's titles: done, item, board, status, date, priority, actions. Wide (the
 * @container is the My Work page) they line up as a table. Narrow, a row is one line, like the board's list on a phone:
 * done, the name, a flag for a high priority, the date and the status. The rest is in the item panel, a tap away.
 */
/** The Board column widens (--my-work-board, set by the view) when it also shows team tags. */
export const MY_WORK_COLUMNS = "grid grid-cols-[2.5rem_minmax(0,1fr)_auto] pl-1 @4xl:grid-cols-[2.5rem_minmax(0,1fr)_var(--my-work-board,10rem)_9rem_8rem_9rem_6rem]";

/** The Boards tab's rows: the section names the board, so there is no Board column. */
export const MY_WORK_COLUMNS_NO_BOARD = "grid grid-cols-[2.5rem_minmax(0,1fr)_auto] pl-1 @4xl:grid-cols-[2.5rem_minmax(0,1fr)_9rem_8rem_9rem_6rem]";

// Shown on hover, on the active row, while anything in the row has focus, and always on touch screens.
// The three slots, in order, as their tooltips name them.
const KINDS = ["Status", "Date", "Priority"] as const;
const SLOTS = ["status", "date", "priority"] as const;
const REVEAL = "opacity-0 group-hover:opacity-100 group-data-[active]:opacity-100 group-focus-within:opacity-100 focus-visible:opacity-100 [@media(hover:none)]:opacity-100";
// The row's buttons are 44px on a touch screen (DESIGN.md: touch); the wide row grows to fit them.
const TOUCH = "pointer-coarse:size-11";

export function MyWorkRow({ item, columns, ctx, api, active, activeTeamId, teamName, showBoard = true, snoozeOpen, onSnoozeOpenChange, onAddSubitem, onMoveBoard, onActivate }: {
  item: MyWorkItem; columns: Column[]; ctx: CellContext; api: MyWorkApi; active: boolean; activeTeamId: string;
  /** Set when the list mixes teams: a row from a team other than the active one shows its team's tag. */
  teamName?: string;
  /** False on the Boards tab, whose section names the board: no Board column; a subitem's parent and the team tag
   *  follow the name instead. */
  showBoard?: boolean;
  snoozeOpen?: boolean; onSnoozeOpenChange?(open: boolean): void;
  /** Opens the add-subitem box under the row; a subitem's row has no button (subitems don't nest). */
  onAddSubitem?(): void;
  /** Opens Move to another board: the board's name is then a button. A subitem's stays text (it moves with its parent). */
  onMoveBoard?(): void;
  onActivate(): void;
}) {
  // Three fixed slots (status, date, priority) so cells line up across rows from different boards.
  const slots = [item.statusColumnId, item.dateColumnId, item.priorityColumnId].map((id) => columns.find((c) => c.id === id));
  // The active team's rows carry no tag: only another team's row says where it's from.
  const tag = teamName && item.teamId !== activeTeamId ? teamName : undefined;
  // Marked done: the check draws in, the status cell sweeps to Done, then the row fades and leaves (use-my-work).
  const leaving = api.leaving.has(item.id);
  const priority = slots[2];
  const flag = priorityFlag(priority, priority && item.values[priority.id]);
  return (
    <div
      role="listitem"
      aria-label={item.name}
      aria-current={active || undefined}
      data-active={active || undefined}
      data-leaving={leaving || undefined}
      onClick={onActivate}
      className={cn(showBoard ? MY_WORK_COLUMNS : MY_WORK_COLUMNS_NO_BOARD, "group h-11 border-b border-grid-line transition-opacity duration-150 data-[leaving]:opacity-0 data-[leaving]:delay-400 @4xl:h-10 pointer-coarse:@4xl:h-11", active ? "bg-row-selected" : "hover:bg-row-hover")}
    >
      <div className="flex items-center justify-center">
        <Tooltip>
          <TooltipTrigger asChild>
            {/* An empty circle, so it doesn't read as "already done"; it shows the check on hover and focus. */}
            <Button size="icon-xs" variant="ghost" aria-label={`Mark ${item.name} done`} className={cn("text-muted-foreground hover:text-foreground", TOUCH)}
              onClick={(e) => { e.stopPropagation(); void api.markDone(item.id); }}>
              {leaving ? <CheckIcon className="size-3.5 animate-in fade-in zoom-in-50 duration-150" style={{ color: solidColor("green") }} /> : (
                <>
                  <CircleIcon className="group-hover/button:hidden group-focus-visible/button:hidden" />
                  <CircleCheckIcon className="hidden group-hover/button:block group-focus-visible/button:block" />
                </>
              )}
            </Button>
          </TooltipTrigger>
          <TooltipContent>Mark done</TooltipContent>
        </Tooltip>
      </div>
      <div className="flex min-w-0 items-center gap-1.5 pr-2">
        <button type="button" onClick={() => openItem(item.id)}
          className="block h-full min-w-0 flex-1 truncate rounded-sm text-left text-sm outline-none hover:underline focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring @4xl:h-auto @4xl:flex-initial">{item.name}</button>
        {!showBoard && item.parentName ? <span className="min-w-0 shrink-[4] truncate text-xs text-muted-foreground">{item.parentName}</span> : null}
        {!showBoard && tag ? <TeamTag name={tag} shrink /> : null}
        {item.snoozedUntil ? <span className="inline-flex shrink-0 items-center gap-1 text-xs text-muted-foreground"><AlarmClockIcon className="size-3" /> <span className="@max-4xl:sr-only">snoozed</span></span> : null}
      </div>
      {/* Narrow: the end of the line. Wide: display contents, so the board and the three cells are table columns. */}
      <div className="flex min-w-0 items-center gap-2 pr-3 @4xl:contents">
        {flag ? (
          <span role="img" aria-label={`${priority!.title}: ${flag.name}`} title={flag.name} className="shrink-0 @4xl:hidden" style={{ color: accentColor(flag.color) }}>
            <FlagIcon aria-hidden className="size-3.5 fill-current" />
          </span>
        ) : null}
        {/* The team tag sits with the board, so it never takes room from the item's name. */}
        {showBoard ? (
          <div className="hidden max-w-48 min-w-0 items-center gap-1.5 text-xs text-muted-foreground @xl:flex @4xl:max-w-none @4xl:border-l @4xl:border-grid-line @4xl:px-cell @4xl:text-sm">
            {onMoveBoard && !item.parentId ? (
              <Tooltip>
                <TooltipTrigger asChild>
                  <button type="button" aria-label={`Board: ${item.boardName}. Move ${item.name} to another board`}
                    className="min-w-0 truncate rounded-sm text-left outline-none hover:text-foreground hover:underline focus-visible:ring-2 focus-visible:ring-ring pointer-coarse:min-h-11"
                    onClick={(e) => { e.stopPropagation(); onMoveBoard(); }}>{item.boardName}</button>
                </TooltipTrigger>
                <TooltipContent>Move to another board</TooltipContent>
              </Tooltip>
            ) : (
              <span className="min-w-0 truncate">{item.parentName ? `${item.boardName} · ${item.parentName}` : item.boardName}</span>
            )}
            {tag ? <TeamTag name={tag} shrink /> : null}
          </div>
        ) : null}
        {slots.map((c, i) => c
          ? <MyWorkCell key={c.id} slot={SLOTS[i]!} item={item} column={c} ctx={ctx} onCommit={(v) => void api.updateValue(item.id, c.id, v)} />
          : (
            // The board (or its subitems) has no such column: a dash, so the slot doesn't read as an empty value.
            <Tooltip key={`missing-${i}`}>
              <TooltipTrigger asChild>
                <div className="hidden items-center justify-center border-l border-grid-line text-sm text-muted-foreground @4xl:flex">–</div>
              </TooltipTrigger>
              <TooltipContent>{missingColumnText(KINDS[i]!, item.boardName, item.parentId !== null)}</TooltipContent>
            </Tooltip>
          ))}
      </div>
      {/* Narrow, these are in the item panel; the snooze menu still opens here from the keyboard. */}
      <div className={cn("items-center justify-end gap-0.5 pr-1 @4xl:flex @4xl:border-l @4xl:border-grid-line", snoozeOpen ? "col-start-3 row-start-1 flex @4xl:col-auto @4xl:row-auto" : "hidden")}
        onClick={(e) => e.stopPropagation()}>
        {onAddSubitem && !item.parentId ? (
          <Tooltip>
            <TooltipTrigger asChild>
              <Button size="icon-xs" variant="ghost" aria-label={`Add subitem to ${item.name}`} className={cn(REVEAL, TOUCH)} onClick={onAddSubitem}>
                <ListPlusIcon />
              </Button>
            </TooltipTrigger>
            <TooltipContent>Add subitem</TooltipContent>
          </Tooltip>
        ) : null}
        <Button size="icon-xs" variant="ghost" asChild className={cn(REVEAL, TOUCH)}>
          <Link href={itemHref(item)} aria-label={`Open ${item.name} on its board`}
            onClick={item.teamId === activeTeamId ? undefined : (e) => void openAsTeam(e, item, itemHref(item))}><ExternalLinkIcon /></Link>
        </Button>
        <SnoozeMenu label={`Snooze ${item.name}`} className={TOUCH} open={snoozeOpen} onOpenChange={onSnoozeOpenChange} onSnooze={(p) => void api.snooze(item.id, p)} />
      </div>
    </div>
  );
}
