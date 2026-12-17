"use client";

import { useDraggable, useDroppable } from "@dnd-kit/react";
import { PlusIcon } from "lucide-react";
import { useEffect, useRef, useState, type CSSProperties, type PointerEvent } from "react";
import { dateSettings, isOverdue } from "@/columns/date/value";
import { labelStyle, solidColor } from "@/columns/shared/label-colors";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { addDays } from "@/lib/days";
import type { Column, Item } from "@/lib/types";
import { cn } from "@/lib/utils";
import { useBoardApi } from "../board-context";
import { InlineAdd } from "../inline-add";
import { openItem } from "../url-actions";
import { formatDayName } from "./agenda";
import { chipLabel, MAX_LANES, type BarSegment, type CalendarEntry, type DayEntry, type DayLayout, type WeekLayout } from "./place";

// The month's weeks (spec "Calendar"): a 7-column grid per week, the day numbers on top, Timeline bars in lanes under
// them, then each day's chips. Hairline grid lines, no shadows (only on a chip being dragged), 4px chips.

/** What a draggable carries to the drop (calendar-view.tsx onDragEnd). */
export interface DragData { itemId: string; mode: "move" | "from" | "to" }

export const dayDropId = (day: string) => `day:${day}`;
export const dayOfDropId = (id: string) => (id.startsWith("day:") ? id.slice(4) : null);

const dayLabel = new Intl.DateTimeFormat("en-US", { weekday: "long", month: "long", day: "numeric", timeZone: "UTC" });
export const formatLongDay = (iso: string) => dayLabel.format(new Date(`${iso}T00:00:00Z`));

export interface GridProps {
  column: Column;
  month: string;
  today: string;
  /** False for imported (read-only) columns: shown, not draggable. */
  movable: boolean;
  /** A bar's body was pressed on this day: the day a move counts from. */
  onGrab(day: string): void;
  /** The day whose inline add field is open. */
  adding: string | null;
  /** Opens (a day) or closes (null) the inline add; absent when items can't be added here (read-only column, no group). */
  onAdding?(day: string | null): void;
  /** Adds an item with this name on the day (the board's first group). */
  onCreate(day: string, name: string): void;
}

export function WeekRow({ week, layout, ...props }: GridProps & { week: string[]; layout: WeekLayout }) {
  const lanes = Math.min(layout.lanes, MAX_LANES);
  const style: CSSProperties = { gridTemplateRows: `1.75rem${lanes ? ` repeat(${lanes}, 1.5rem)` : ""} auto` };
  // The day under the pointer, for its "+": its chips sit on top of the day's box, so both report it.
  const [hovered, setHovered] = useState<string | null>(null);
  const hover = (day: string) => ({
    onPointerEnter: () => setHovered(day),
    onPointerLeave: () => setHovered((h) => (h === day ? null : h)),
  });
  return (
    <div className="grid grid-cols-7 gap-y-0.5" style={style}>
      {week.map((day, col) => <DayCell key={day} day={day} col={col} hovered={hovered === day} {...hover(day)} {...props} />)}
      {layout.bars.filter((b) => b.lane < MAX_LANES).map((bar) => <Bar key={`${bar.entry.item.id}:${bar.start}`} bar={bar} {...props} />)}
      {week.map((day, col) => (
        <DayChips key={day} day={day} col={col} row={lanes + 2} layout={layout.days.get(day)!} {...hover(day)} {...props} />
      ))}
    </div>
  );
}

type Hover = { onPointerEnter(): void; onPointerLeave(): void };

/**
 * The day's box (the drop target, behind its bars and chips): hairlines, the day number, today in a primary circle,
 * and a "+" that adds an item on the day: shown on hover, on keyboard focus, and always on touch screens.
 */
function DayCell({ day, col, month, today, hovered, onAdding, onPointerEnter, onPointerLeave }: GridProps & Hover & { day: string; col: number; hovered: boolean }) {
  const { ref, isDropTarget } = useDroppable({ id: dayDropId(day) });
  const inMonth = day.startsWith(month);
  return (
    <div
      ref={ref}
      data-day={day}
      data-drop-target={isDropTarget || undefined}
      className={cn(
        "border-b border-grid-line px-1.5 pt-1 data-[drop-target]:ring-2 data-[drop-target]:ring-cell-focus data-[drop-target]:ring-inset",
        col < 6 && "border-r",
      )}
      style={{ gridColumn: col + 1, gridRow: "1 / -1" }}
      onPointerEnter={onPointerEnter}
      onPointerLeave={onPointerLeave}
    >
      <div className="flex items-center justify-between">
        <span
          aria-hidden
          className={cn(
            "inline-flex size-6 items-center justify-center rounded-full text-xs tabular-nums",
            day === today ? "bg-primary font-semibold text-primary-foreground" : inMonth ? "text-foreground" : "text-muted-foreground",
          )}
        >
          {Number(day.slice(8))}
        </span>
        {onAdding ? (
          <button
            type="button"
            data-add-day={day}
            aria-label={`Add item on ${formatDayName(day)}`}
            className={cn(
              "inline-flex size-6 items-center justify-center rounded-sm text-muted-foreground opacity-0 outline-none transition-opacity duration-100",
              "hover:bg-muted hover:text-foreground focus-visible:opacity-100 focus-visible:ring-2 focus-visible:ring-ring [@media(hover:none)]:opacity-100",
              hovered && "opacity-100",
              // 44px on touch screens; the negative margins keep the day's top row 24px tall, as with a mouse.
              "pointer-coarse:-my-2.5 pointer-coarse:-mr-1.5 pointer-coarse:size-11",
            )}
            onClick={() => onAdding(day)}
          >
            <PlusIcon className="size-4" />
          </button>
        ) : null}
      </div>
    </div>
  );
}

/** A day's inline add field (when open), its chips (up to 3) and its "+N more", which opens the day's full list. */
function DayChips({ day, col, row, layout, onPointerEnter, onPointerLeave, ...props }: GridProps & Hover & { day: string; col: number; row: number; layout: DayLayout }) {
  const { adding, onAdding, onCreate } = props;
  return (
    <div className="flex min-w-0 flex-col gap-0.5 px-1 pb-1" style={{ gridColumn: col + 1, gridRow: row }} onPointerEnter={onPointerEnter} onPointerLeave={onPointerLeave}>
      {adding === day && onAdding ? <AddOnDay day={day} onCreate={(name) => onCreate(day, name)} onClose={() => onAdding(null)} /> : null}
      {layout.chips.map((entry) => <Chip key={entry.item.id} entry={entry} {...props} />)}
      {layout.more > 0 ? <MorePopover day={day} layout={layout} {...props} /> : null}
    </div>
  );
}

/**
 * The day's "+ Add item" field (the board's inline add): Enter adds and stays open for the next, Esc closes it and
 * puts focus back on the day's "+", leaving the field (with or without a name typed) closes it.
 */
function AddOnDay({ day, onCreate, onClose }: { day: string; onCreate(name: string): void; onClose(): void }) {
  const ref = useRef<HTMLDivElement>(null);
  const escaped = useRef(false);
  useEffect(() => {
    ref.current?.querySelector("input")?.focus();
  }, []);
  return (
    <div
      ref={ref}
      className="flex h-6 shrink-0 items-center rounded-sm bg-background px-1.5 ring-2 ring-cell-focus"
      onKeyDownCapture={(e) => {
        if (e.key === "Escape") escaped.current = true;
      }}
      onBlur={(e) => {
        if (e.currentTarget.contains(e.relatedTarget as Node | null)) return;
        onClose();
        if (escaped.current) document.querySelector<HTMLElement>(`button[data-add-day="${day}"]`)?.focus();
      }}
    >
      <InlineAdd label={`Add item on ${formatDayName(day)}`} placeholder="+ Add item" className="text-xs" onAdd={onCreate} />
    </div>
  );
}

export function useOverdue(entry: CalendarEntry, column: Column, today: string): boolean {
  const api = useBoardApi();
  if (!dateSettings(column.settings).highlightOverdue) return false;
  const last = entry.kind === "day" ? entry.value : { date: entry.value.to };
  return isOverdue(last, today, api.cellContext.isDone(entry.item));
}

export function groupColor(item: Item, groups: { id: string; color: string }[]): string {
  return groups.find((g) => g.id === item.groupId)?.color ?? "gray";
}

/**
 * The chip's look: a 3px bar in the group colour on its soft tint. Overdue, the text is the overdue red, which only
 * reads on the page's own background, so the chip drops its tint and keeps the bar (with a dotted underline and the
 * word for screen readers, as the table's date cell does).
 */
export function chipStyle(color: string, overdue: boolean, bar = true): CSSProperties {
  return {
    ...(overdue ? {} : labelStyle(color)),
    ...(bar ? { borderLeftWidth: 3, borderLeftColor: solidColor(color) } : {}),
  };
}

/**
 * The name (the time first when the Date has one). Screen readers hear `chipLabel` instead, as one string: split
 * across a hidden span, Chromium put a space before the comma ("Write post , Friday…").
 */
function ChipText({ entry, time, overdue }: { entry: CalendarEntry; time?: string; overdue: boolean }) {
  return (
    <span className={cn("block truncate", overdue && "underline decoration-dotted underline-offset-4")}>
      <span aria-hidden>
        {time ? <span className="tabular-nums">{time} </span> : null}
        {entry.item.name}
      </span>
      <span className="sr-only">{chipLabel(entry, formatLongDay, { time, overdue })}</span>
    </span>
  );
}

/** Opens the item on a click; a drag also ends in a click, so only one without movement counts (like kanban cards). */
export function useClickOpen(itemId: string) {
  const pressedAt = useRef<{ x: number; y: number } | null>(null);
  return {
    onPointerDown: (e: PointerEvent) => {
      pressedAt.current = { x: e.clientX, y: e.clientY };
    },
    onClick: (e: { clientX: number; clientY: number }) => {
      const start = pressedAt.current;
      if (start && Math.hypot(e.clientX - start.x, e.clientY - start.y) > 4) return;
      openItem(itemId);
    },
  };
}

export const CHIP_CLASS =
  "flex h-6 w-full min-w-0 shrink-0 items-center rounded-sm px-1.5 text-left text-xs font-medium outline-none focus-visible:ring-2 focus-visible:ring-ring";

function Chip({ entry, column, today, movable }: GridProps & { entry: DayEntry }) {
  const api = useBoardApi();
  const data: DragData = { itemId: entry.item.id, mode: "move" };
  const { ref, isDragging } = useDraggable({ id: `chip:${entry.item.id}`, data, disabled: !movable });
  const overdue = useOverdue(entry, column, today);
  const click = useClickOpen(entry.item.id);
  const time = dateSettings(column.settings).includeTime ? entry.value.time : undefined;
  return (
    <button
      ref={ref}
      type="button"
      title={overdue ? "Overdue" : undefined}
      data-dragging={isDragging || undefined}
      className={cn(
        CHIP_CLASS,
        overdue && "border border-grid-line bg-background text-destructive",
        movable ? "cursor-grab" : "cursor-pointer",
        "data-[dragging]:shadow-md",
      )}
      style={chipStyle(groupColor(entry.item, api.board.groups), overdue)}
      {...click}
    >
      <ChipText entry={entry} time={time} overdue={overdue} />
    </button>
  );
}

/** One week's piece of a Timeline bar: the body moves the range, the ends (desktop) resize it. */
function Bar({ bar, column, today, movable, onGrab }: GridProps & { bar: BarSegment }) {
  const api = useBoardApi();
  const { entry } = bar;
  const data: DragData = { itemId: entry.item.id, mode: "move" };
  const { ref, isDragging } = useDraggable({ id: `bar:${entry.item.id}:${bar.start}`, data, disabled: !movable });
  const overdue = useOverdue(entry, column, today);
  const click = useClickOpen(entry.item.id);
  const color = groupColor(entry.item, api.board.groups);
  return (
    <div
      className={cn("relative min-w-0", bar.startsHere && "ml-1", bar.endsHere && "mr-1")}
      style={{ gridColumn: `${bar.col + 1} / span ${bar.span}`, gridRow: bar.lane + 2 }}
    >
      <button
        ref={ref}
        type="button"
        title={overdue ? "Overdue" : undefined}
        data-dragging={isDragging || undefined}
        className={cn(
          CHIP_CLASS,
          !bar.startsHere && "rounded-l-none",
          !bar.endsHere && "rounded-r-none",
          overdue && "border border-grid-line bg-background text-destructive",
          movable ? "cursor-grab" : "cursor-pointer",
          "data-[dragging]:shadow-md",
        )}
        style={chipStyle(color, overdue, bar.startsHere)}
        onPointerDown={(e) => {
          click.onPointerDown(e);
          // The day under the pointer: a move counts days from here, so the bar keeps its place under the pointer.
          const rect = e.currentTarget.getBoundingClientRect();
          const offset = Math.min(bar.span - 1, Math.max(0, Math.floor(((e.clientX - rect.left) / rect.width) * bar.span)));
          onGrab(addDays(bar.start, offset));
        }}
        onClick={click.onClick}
      >
        <ChipText entry={entry} overdue={overdue} />
      </button>
      {movable && bar.startsHere ? <ResizeHandle itemId={entry.item.id} end="from" /> : null}
      {movable && bar.endsHere ? <ResizeHandle itemId={entry.item.id} end="to" /> : null}
    </div>
  );
}

/** A bar end's resize grip: pointer only, on desktop (spec: resize handles are desktop only). */
function ResizeHandle({ itemId, end }: { itemId: string; end: "from" | "to" }) {
  const data: DragData = { itemId, mode: end };
  const { ref } = useDraggable({ id: `${end}:${itemId}`, data });
  return (
    <span
      ref={ref}
      aria-hidden
      className={cn(
        "absolute inset-y-0 hidden w-2 cursor-ew-resize md:block pointer-coarse:hidden",
        end === "from" ? "left-0" : "right-0",
      )}
    />
  );
}

/** "+4 more": a popover with the day's full list, each row opening its item. */
function MorePopover({ day, layout, column, today }: GridProps & { day: string; layout: DayLayout }) {
  const api = useBoardApi();
  return (
    <Popover>
      <PopoverTrigger asChild>
        <button
          type="button"
          aria-label={`${layout.more} more on ${formatLongDay(day)}`}
          className="flex h-6 shrink-0 items-center rounded-sm px-1.5 text-left text-xs font-medium text-muted-foreground outline-none hover:bg-muted hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring"
        >
          +{layout.more} more
        </button>
      </PopoverTrigger>
      <PopoverContent align="start" className="w-64 gap-1.5 p-2">
        <p className="px-1 text-xs font-medium text-muted-foreground">{formatLongDay(day)}</p>
        <ul className="flex max-h-72 flex-col gap-0.5 overflow-y-auto">
          {layout.all.map((entry) => (
            <li key={entry.item.id}>
              <ListChip entry={entry} color={groupColor(entry.item, api.board.groups)} column={column} today={today} />
            </li>
          ))}
        </ul>
      </PopoverContent>
    </Popover>
  );
}

function ListChip({ entry, color, column, today }: { entry: CalendarEntry; color: string; column: Column; today: string }) {
  const overdue = useOverdue(entry, column, today);
  const time = entry.kind === "day" && dateSettings(column.settings).includeTime ? entry.value.time : undefined;
  return (
    <button
      type="button"
      title={overdue ? "Overdue" : undefined}
      className={cn(CHIP_CLASS, overdue && "border border-grid-line bg-background text-destructive")}
      style={chipStyle(color, overdue)}
      onClick={() => openItem(entry.item.id)}
    >
      <ChipText entry={entry} time={time} overdue={overdue} />
    </button>
  );
}
