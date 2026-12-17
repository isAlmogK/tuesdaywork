"use client";

import { ChevronDownIcon, ChevronRightIcon } from "lucide-react";
import { useId, type ReactNode } from "react";
import { accentColor, solidColor } from "@/columns/shared/label-colors";
import { cn } from "@/lib/utils";
import { interleave, type MyWorkEvent } from "./calendar-events";
import { EventRow } from "./event-row";
import { MY_WORK_COLUMNS, MY_WORK_COLUMNS_NO_BOARD } from "./my-work-row";
import type { MyWorkItem } from "./types";

const COLUMN_TITLES = ["Board", "Status", "Date", "Priority"];

/** The one column header of a My Work tab: sticks to the top of the page's scroll, wide layout only. Section titles
 *  stick under it. */
export function MyWorkColumns({ boardColumn = true }: { boardColumn?: boolean }) {
  return (
    <div aria-hidden className={cn(boardColumn ? MY_WORK_COLUMNS : MY_WORK_COLUMNS_NO_BOARD, "sticky top-0 z-20 hidden h-9 border-y border-grid-line bg-header-bg text-xs font-medium text-muted-foreground @4xl:grid")}>
      <span />
      <span className="flex items-center px-2">Item</span>
      {(boardColumn ? COLUMN_TITLES : COLUMN_TITLES.slice(1)).map((t) => <span key={t} className="flex items-center justify-center border-l border-grid-line">{t}</span>)}
      <span className="border-l border-grid-line" />
    </div>
  );
}

/**
 * One section of My Work, drawn like a board group: the title and count, then the rows, with a 4px bar down the left
 * edge in the section's label colour (neutral without one). The tab draws the column titles once (MyWorkColumns).
 * With onToggle the title collapses it.
 * Calendar events sit among the items by day (onEventDone gives each a Mark done button); the count stays the item
 * count. Notices (Reconnect, Couldn't load your calendar) come first.
 */
export function MyWorkSection({ label, items, renderItem, events, onEventDone, notices, countLabel, color, collapsed = false, onToggle, empty, lead, actions, footer }: {
  label: string; items: MyWorkItem[]; renderItem(item: MyWorkItem): ReactNode; events?: MyWorkEvent[]; onEventDone?(event: MyWorkEvent): void; notices?: ReactNode;
  /** In place of "N items" (the Calendar group counts events). */
  countLabel?: string;
  /** Before the label, inside the toggle (the Boards tab's colour square and workspace). */
  lead?: ReactNode;
  /** At the right end of the heading, outside the toggle (Open board and the board menu). */
  actions?: ReactNode;
  /** Under the rows while expanded (My Work's add row). */ footer?: ReactNode;
  color?: string; collapsed?: boolean; onToggle?(): void;
  /** Shown when there are no rows: a muted line, or a node of its own (Today is clear.). */
  empty?: ReactNode;
}) {
  const count = items.length;
  const byId = new Map(items.map((i) => [i.id, i]));
  const rows = interleave(events, items);
  const hasRows = rows.length > 0;
  const lined = hasRows || Boolean(notices);
  const id = useId();
  const labelId = `${id}-label`;
  const listId = `${id}-list`;
  const ink = color ? accentColor(color) : undefined;
  const title = (
    <>
      {lead}
      <span id={labelId} className="truncate text-sm font-semibold" style={{ color: ink }}>{label}</span>
      <span className="shrink-0 text-xs font-normal tabular-nums text-muted-foreground">{countLabel ?? `${count} ${count === 1 ? "item" : "items"}`}</span>
    </>
  );
  return (
    <section aria-labelledby={labelId} className="mt-6">
      <h2 className="sticky top-0 z-10 @4xl:top-9 flex items-center gap-2 bg-background pb-1 pt-2">
        {onToggle ? (
          <button type="button" aria-expanded={!collapsed} aria-controls={listId} onClick={onToggle}
            className="flex min-w-0 items-center gap-1.5 rounded-md px-1 py-0.5 hover:bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">
            {collapsed ? <ChevronRightIcon className="size-4 shrink-0" style={{ color: ink }} /> : <ChevronDownIcon className="size-4 shrink-0" style={{ color: ink }} />}
            {title}
          </button>
        ) : <span className="flex min-w-0 items-center gap-1.5 px-1">{title}</span>}
        {actions ? <span className="ml-auto flex shrink-0 items-center gap-1">{actions}</span> : null}
      </h2>
      <div className="relative">
        {collapsed ? null : (
          <span aria-hidden className="pointer-events-none absolute inset-y-0 left-0 z-[1] w-1" style={{ backgroundColor: color ? solidColor(color) : "var(--muted-foreground)" }} />
        )}
        <div id={listId} role="list" aria-labelledby={labelId} hidden={collapsed} className={cn(lined && "border-t border-grid-line")}>
          {collapsed ? null : (
            <>
              {notices}
              {rows.map((r) => (r.kind === "event" ? <EventRow key={`event:${r.event.id}`} event={r.event} onDone={onEventDone} /> : renderItem(byId.get(r.itemId)!)))}
            </>
          )}
        </div>
        {!collapsed && !hasRows && empty ? (typeof empty === "string" ? <p className="px-4 py-3 text-xs text-muted-foreground">{empty}</p> : empty) : null}
        {collapsed ? null : footer}
      </div>
    </section>
  );
}
