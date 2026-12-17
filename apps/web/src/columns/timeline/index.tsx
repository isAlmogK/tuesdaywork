"use client";

import { AlertCircleIcon, CalendarIcon } from "lucide-react";
import { useState } from "react";
import { Button } from "@/components/ui/button";
import { Calendar } from "@/components/ui/calendar";
import { fromIso, toIsoDay } from "@/lib/days";
import { cn } from "@/lib/utils";
import { formatDuration, formatTimelineShort, nextTimelineRange, shownTimelineRange, timelineDays, timelineProgress, type TimelineValue } from "../date/value";
import { labelColor, solidColor } from "../shared/label-colors";
import { PopoverEditor } from "../shared/popover-editor";
import type { CellProps, ColumnUi, EditorProps } from "../types";

function TimelineCell({ value, column, item, ctx }: CellProps<TimelineValue>) {
  if (!value) {
    return (
      <div className="group/timeline flex h-full w-full min-w-0 items-center px-cell">
        <span className="hidden h-6 w-full items-center justify-center gap-1 rounded-full bg-muted text-xs text-muted-foreground group-hover/timeline:flex">
          <CalendarIcon className="size-3" aria-hidden />Set dates
        </span>
      </div>
    );
  }
  const today = toIsoDay(new Date());
  const overdue = value.to < today && !ctx.isDone(item);
  const range = formatTimelineShort(value);
  const days = formatDuration(timelineDays(value));
  const always = column.settings.showDuration === true;
  const fill = overdue ? 1 : timelineProgress(value, today);
  const color = overdue ? "red" : (ctx.groupColor?.(item) ?? "gray");
  const label = (
    <>
      {overdue ? <AlertCircleIcon className="size-3 shrink-0" aria-hidden /> : null}
      {always ? <span className="truncate">{range} · {days}</span> : (
        <>
          <span className="truncate group-hover/timeline:hidden">{range}</span>
          <span className="hidden truncate group-hover/timeline:inline">{days}</span>
        </>
      )}
    </>
  );
  const row = "flex h-full items-center justify-center gap-1 px-2";
  return (
    <div className="group/timeline flex h-full w-full min-w-0 items-center px-cell" title={`${overdue ? "Overdue · " : ""}${range} · ${days}`}>
      <div
        className="relative h-6 w-full overflow-hidden rounded-full text-xs tabular-nums"
        style={{ backgroundColor: "var(--timeline-track)", color: "var(--timeline-track-on)" }}
      >
        <span aria-hidden className="absolute inset-y-0 left-0" style={{ width: `${fill * 100}%`, backgroundColor: solidColor(color) }} />
        <span className={cn("relative", row)}>
          {overdue ? <span className="sr-only">Overdue: </span> : null}
          {label}
        </span>
        {/* The same label in the fill's text colour, clipped to the filled part, so both parts read. */}
        <span
          aria-hidden
          className={cn("absolute inset-0", row)}
          style={{ clipPath: `inset(0 ${100 - fill * 100}% 0 0)`, color: `var(--label-${labelColor(color)}-on)` }}
        >
          {label}
        </span>
      </div>
    </div>
  );
}

function TimelineEditor({ value, onCommit, onCancel }: EditorProps<TimelineValue>) {
  const [range, setRange] = useState<{ from: string; to?: string } | null>(value ?? null);
  const [twoMonths] = useState(() => typeof window === "undefined" || window.matchMedia("(min-width: 640px)").matches);
  const picked: TimelineValue | null = shownTimelineRange(range);
  // react-day-picker draws no start for a range without an end, so a start alone is drawn as one day.
  const selected = picked ? { from: fromIso(picked.from), to: fromIso(picked.to) } : undefined;
  return (
    <PopoverEditor
      className="w-auto p-3"
      onClose={(cancelled) => {
        // A click outside with only a start picked saves a one-day range.
        if (!cancelled && picked) onCommit(picked);
        else onCancel();
      }}
    >
      <div className="mb-2 flex items-center justify-between gap-4 text-sm">
        <span className="font-medium tabular-nums">
          {!range ? "Pick a start date" : !range.to || !picked ? "Pick an end date" : formatTimelineShort(picked)}
        </span>
        {range?.to && picked ? <span className="text-muted-foreground tabular-nums">{formatDuration(timelineDays(picked))}</span> : null}
      </div>
      <Calendar
        mode="range"
        numberOfMonths={twoMonths ? 2 : 1}
        defaultMonth={range ? fromIso(range.from) : new Date()}
        selected={selected}
        onSelect={(_next, day) => {
          const next = nextTimelineRange(range, toIsoDay(day));
          // The end day is the last click of a range: it saves and closes.
          if (next.to !== undefined) onCommit({ from: next.from, to: next.to });
          else setRange(next);
        }}
        autoFocus
      />
      <div className="mt-2 flex">
        <Button type="button" size="xs" variant="ghost" onClick={() => onCommit(null)}>Clear</Button>
      </div>
    </PopoverEditor>
  );
}

export const timeline: ColumnUi<TimelineValue> = {
  Cell: TimelineCell,
  Editor: TimelineEditor,
  sortValue: (value) => (value ? `${value.from} ${value.to}` : null),
};
