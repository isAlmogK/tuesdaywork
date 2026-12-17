"use client";

import { CalendarIcon, CalendarX2Icon, CircleCheckIcon, CircleIcon } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import { cn } from "@/lib/utils";
import { eventWhen, reconnectHref, type MyWorkEvent } from "./calendar-events";
import { MY_WORK_COLUMNS } from "./my-work-row";

/**
 * A Google Calendar event in My Work, on a faint muted fill so it doesn't read as a task. Its first cell is Mark done,
 * drawn like a task's (a circle, the check on hover): done hides the event from My Work and changes nothing in Google
 * Calendar. The title is the link to Google Calendar. Wide, it lines up with the item columns: the title under Item,
 * the calendar under Board and the start ("14:30", "Tue 14:30") as an outline pill under Date. Narrow, one line:
 * title, start, calendar. Without onDone (nothing to save it with) the first cell is the calendar icon.
 */
export function EventRow({ event, onDone }: { event: MyWorkEvent; onDone?(event: MyWorkEvent): void }) {
  const when = eventWhen(event);
  const cell = "hidden border-l border-grid-line @4xl:flex";
  return (
    <div role="listitem" aria-label={event.title}
      className={cn(MY_WORK_COLUMNS, "group min-h-10 items-center border-b border-grid-line bg-muted/40 text-sm hover:bg-row-hover pointer-coarse:min-h-11 @4xl:h-10 @4xl:items-stretch")}>
      <span className="flex items-center justify-center">
        {onDone ? (
          <Tooltip>
            <TooltipTrigger asChild>
              <Button size="icon-xs" variant="ghost" aria-label={`Mark ${event.title} done`} className="text-muted-foreground hover:text-foreground pointer-coarse:size-11"
                onClick={() => onDone(event)}>
                <CircleIcon className="group-hover/button:hidden group-focus-visible/button:hidden" />
                <CircleCheckIcon className="hidden group-hover/button:block group-focus-visible/button:block" />
              </Button>
            </TooltipTrigger>
            <TooltipContent>Mark done</TooltipContent>
          </Tooltip>
        ) : <CalendarIcon aria-hidden className="size-4 shrink-0 text-muted-foreground" />}
      </span>
      <span className="col-span-2 flex min-w-0 items-center gap-2 pr-3 @4xl:col-span-1 @4xl:pr-2">
        <a href={event.link} target="_blank" rel="noreferrer" title={`${event.title} · ${event.time ?? "All day"} · ${event.calendarName}`}
          className="min-w-0 truncate rounded-sm underline-offset-4 hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">
          {event.title}<span className="sr-only"> (opens in Google Calendar)</span>
        </a>
        <span className="ml-auto shrink-0 tabular-nums text-muted-foreground @4xl:hidden">{when}</span>
        <span className="hidden max-w-40 shrink-0 truncate text-xs text-muted-foreground @xl:inline @4xl:hidden">{event.calendarName}</span>
      </span>
      <span className={cn(cell, "min-w-0 items-center px-cell text-muted-foreground")}>
        {/* The calendar icon stays with the calendar's name, so the row still reads as an event. */}
        <CalendarIcon aria-hidden className="mr-1.5 size-3.5 shrink-0" />
        <span className="min-w-0 truncate">{event.calendarName}</span>
      </span>
      <span aria-hidden className={cell} />
      <span className={cn(cell, "items-center justify-center px-2")}>
        <span className="max-w-full truncate rounded-full border px-3 py-0.5 text-xs tabular-nums text-muted-foreground">{when}</span>
      </span>
      <span aria-hidden className={cell} />
      <span aria-hidden className={cell} />
    </div>
  );
}

/** Today's first row when the calendar can't be shown: Google refused the connection, or the events didn't load. */
export function CalendarNotice({ kind, canWrite = false, onRetry }: { kind: "reconnect" | "error"; canWrite?: boolean; onRetry(): void }) {
  return (
    <div role="listitem" className={cn(MY_WORK_COLUMNS, "min-h-10 items-center border-b border-grid-line text-sm pointer-coarse:min-h-11 @4xl:h-10")}>
      <span className="flex items-center justify-center">
        <CalendarX2Icon aria-hidden className="size-4 shrink-0 text-muted-foreground" />
      </span>
      <span className="col-span-2 flex min-w-0 items-center gap-2 pr-3 @4xl:col-span-6">
        {kind === "reconnect" ? (
          // A full page load: the route sends the browser on to Google.
          <a href={reconnectHref(canWrite)} className="truncate underline-offset-4 hover:underline focus-visible:underline focus-visible:outline-none">Reconnect Google Calendar</a>
        ) : (
          <>
            <span role="status" className="min-w-0 truncate text-muted-foreground">Couldn&apos;t load your calendar</span>
            <Button size="sm" variant="ghost" className="pointer-coarse:h-11" onClick={onRetry}>Retry</Button>
          </>
        )}
      </span>
    </div>
  );
}
