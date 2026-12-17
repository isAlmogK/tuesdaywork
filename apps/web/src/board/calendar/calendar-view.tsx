"use client";

import { DragDropProvider, PointerSensor } from "@dnd-kit/react";
import { ChevronLeftIcon, ChevronRightIcon } from "lucide-react";
import { useMemo, useRef, useState, type ReactNode } from "react";
import { COLUMN_META, isReadOnlyColumn } from "@/columns/meta";
import { BoardArt } from "@/components/empty-art";
import { EmptyState } from "@/components/empty-state";
import { Button } from "@/components/ui/button";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import { formatMonth, toIsoDay } from "@/lib/days";
import type { Item } from "@/lib/types";
import { usePhone } from "@/lib/use-phone";
import { useBoardApi } from "../board-context";
import { firstGroupId } from "../new-item";
import { uniqueTitle } from "../table/unique-title";
import { useView } from "../view/view-context";
import { AgendaList } from "./agenda-list";
import { calendarColumn, calendarColumns } from "./column";
import { GoogleSync } from "./google-sync";
import { WEEKDAYS, monthMatrix, monthOf, shiftMonth } from "./month";
import { dayOfDropId, WeekRow, type DragData } from "./month-grid";
import { dropValue, valueOnDay } from "./moves";
import { NoDateList } from "./no-date-list";
import { calendarEntries, layoutWeek, type CalendarEntry } from "./place";
import { useCalendarUrl, useRestoreCalendar } from "./use-calendar";

// Pointer only: a chip is a button, so Enter and Space open its item (the panel edits the date) rather than pick it up.
// On touch a long press (250ms, the sensor's default) starts a drag, so scrolling still works.
const SENSORS = [PointerSensor];

/**
 * The board's Calendar view (spec "Calendar"): a month of the chosen Date or Timeline column. `items` are the view's
 * visible top-level items in its order (search, Person, Filter and Sort apply; Hide and Group by don't).
 */
export function CalendarView({ items }: { items: Item[] }) {
  const api = useBoardApi();
  const { view } = useView();
  const url = useCalendarUrl();
  useRestoreCalendar();
  const today = toIsoDay(new Date());
  const month = url.month ?? monthOf(today);
  const column = calendarColumn(api.itemColumns, url.cal);
  const grabbed = useRef<string | null>(null);
  const phone = usePhone();
  const [noDateOpen, setNoDateOpen] = useState(false);
  const [adding, setAdding] = useState<string | null>(null);

  const placed = useMemo(() => (column ? calendarEntries(items, column) : { entries: [], undated: [] }), [items, column]);
  const weeks = useMemo(() => monthMatrix(month), [month]);
  // With a Sort, a day keeps the view's order; without one, untimed chips first, then by time.
  const byTime = view.sorts.length === 0;
  const layouts = useMemo(() => weeks.map((week) => layoutWeek(week, placed.entries, { byTime })), [weeks, placed.entries, byTime]);
  const byId = useMemo(() => new Map(placed.entries.map((e) => [e.item.id, e])), [placed.entries]);

  if (!column) {
    const titles = api.itemColumns.map((c) => c.title);
    return (
      <EmptyState art={<BoardArt />} message="This board has no Date or Timeline column." hint="Add one to see the items by day.">
        <Button variant="outline" onClick={() => void api.createColumn({ scope: "item", type: "date", title: uniqueTitle(titles, COLUMN_META.date.label) })}>
          Add a Date column
        </Button>
      </EmptyState>
    );
  }

  const movable = !isReadOnlyColumn(column);
  // New items go to the board's first group with the day set (newItemTarget's first-group rule).
  const groupId = firstGroupId(api.board.groups);
  const canAdd = movable && groupId !== null;
  const create = (day: string, name: string) => {
    if (groupId) void api.createItem({ groupId, name, values: { [column.id]: valueOnDay(column.type, day) } });
  };
  const header = (children?: ReactNode) => (
    <CalendarHeader month={month} onMonth={(m) => url.set({ month: m })} today={today}>
      <GoogleSync boardId={api.board.id} columns={calendarColumns(api.itemColumns)} currentColumnId={column.id} me={api.me} compact={phone} />
      {children}
    </CalendarHeader>
  );

  if (phone) {
    return (
      <div className="flex min-h-0 flex-1 flex-col">
        {header()}
        <AgendaList entries={placed.entries} undated={placed.undated} month={month} today={today} column={column} byTime={byTime} />
      </div>
    );
  }

  const drop = (data: DragData, day: string) => {
    const entry: CalendarEntry | undefined = byId.get(data.itemId);
    if (!entry) {
      // An undated item (the "No date" list) dropped on a day: that day, or a one-day range.
      if (!api.itemsById[data.itemId]) return;
      api.updateItem(data.itemId, { values: { [column.id]: valueOnDay(column.type, day) } });
      return;
    }
    const grab = entry.kind === "day"
      ? entry.value.date
      : data.mode === "from" ? entry.value.from : data.mode === "to" ? entry.value.to : grabbed.current ?? entry.value.from;
    const next = dropValue({ mode: data.mode, value: entry.value, grabbed: grab }, day);
    if (next) api.updateItem(entry.item.id, { values: { [column.id]: next } });
  };

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      {header(
        <Button
          size="sm"
          variant={noDateOpen ? "secondary" : "ghost"}
          aria-pressed={noDateOpen}
          className="tabular-nums pointer-coarse:h-11"
          onClick={() => setNoDateOpen(!noDateOpen)}
        >
          No date · {placed.undated.length}
        </Button>,
      )}
      <DragDropProvider
        sensors={SENSORS}
        onDragEnd={(event) => {
          const { source, target } = event.operation;
          const day = target ? dayOfDropId(String(target.id)) : null;
          if (!event.canceled && source && day) drop(source.data as DragData, day);
          grabbed.current = null;
        }}
      >
        <div className="flex min-h-0 flex-1">
          <div className="flex min-h-0 min-w-0 flex-1 flex-col">
            <div aria-hidden className="grid shrink-0 grid-cols-7 border-b border-grid-line bg-header-bg text-xs text-muted-foreground">
              {WEEKDAYS.map((d) => <span key={d} className="flex h-8 items-center border-r border-grid-line px-2 last:border-r-0">{d}</span>)}
            </div>
            <div className="min-h-0 flex-1 overflow-y-auto">
              <div className="grid min-h-full" style={{ gridTemplateRows: `repeat(${weeks.length}, minmax(7.5rem, auto))` }}>
                {weeks.map((week, i) => (
                  <WeekRow
                    key={week[0]}
                    week={week}
                    layout={layouts[i]!}
                    column={column}
                    month={month}
                    today={today}
                    movable={movable}
                    onGrab={(day) => {
                      grabbed.current = day;
                    }}
                    adding={adding}
                    onAdding={canAdd ? setAdding : undefined}
                    onCreate={create}
                  />
                ))}
              </div>
            </div>
          </div>
          {noDateOpen ? <NoDateList items={placed.undated} movable={movable} /> : null}
        </div>
      </DragDropProvider>
    </div>
  );
}

/** The month name, then previous, next and Today; `children` sit at the right end. */
function CalendarHeader({ month, today, onMonth, children }: { month: string; today: string; onMonth(month: string): void; children?: ReactNode }) {
  return (
    <div className="flex h-12 shrink-0 items-center gap-1 border-b px-4 md:px-8">
      <h2 aria-live="polite" className="min-w-0 truncate text-lg font-semibold tabular-nums md:mr-2 md:shrink-0">{formatMonth(month)}</h2>
      <MonthButton label="Previous month" onClick={() => onMonth(shiftMonth(month, -1))}><ChevronLeftIcon /></MonthButton>
      <MonthButton label="Next month" onClick={() => onMonth(shiftMonth(month, 1))}><ChevronRightIcon /></MonthButton>
      <Button size="sm" variant="outline" className="ml-1 pointer-coarse:h-11" onClick={() => onMonth(monthOf(today))}>Today</Button>
      <div className="ml-auto flex min-w-0 items-center gap-1">{children}</div>
    </div>
  );
}

function MonthButton({ label, onClick, children }: { label: string; onClick(): void; children: ReactNode }) {
  return (
    <Tooltip>
      <TooltipTrigger asChild>
        <Button size="icon-sm" variant="ghost" aria-label={label} className="pointer-coarse:size-11" onClick={onClick}>{children}</Button>
      </TooltipTrigger>
      <TooltipContent>{label}</TooltipContent>
    </Tooltip>
  );
}
