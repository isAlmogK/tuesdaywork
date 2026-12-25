"use client";

import { useState, type ReactNode } from "react";
import { sameValue } from "@/board/items-store";
import { formatTimelineShort, type TimelineValue } from "@/columns/date/value";
import { uiFor } from "@/columns/registry";
import type { CellContext } from "@/columns/types";
import type { Column } from "@/lib/types";
import { cn } from "@/lib/utils";
import { rollupDateView } from "./rollup-date";
import { asItem, type MyWorkItem } from "./types";

export type CellSlot = "status" | "date" | "priority";

/**
 * How a cell sits in its row. Wide, a table cell: the fill reaches its edges. Narrow, part of one line, in the board
 * list's order: the date as plain muted text, then the status as a chip; the row's flag stands in for the priority.
 */
const CELL = "relative items-stretch @4xl:order-none @4xl:h-auto @4xl:max-w-none @4xl:min-w-0 @4xl:overflow-visible @4xl:rounded-none @4xl:border-l @4xl:border-grid-line @4xl:bg-transparent @4xl:text-foreground";
const NARROW: Record<CellSlot, string> = {
  status: "order-2 h-6 max-w-28 min-w-12 shrink-0 overflow-hidden rounded-sm bg-muted @max-4xl:[&>div]:text-xs",
  date: "order-1 h-6 shrink-0 text-muted-foreground @max-4xl:[&>div]:px-0 @max-4xl:[&>div>span]:text-xs",
  priority: "",
};
/** Narrow, an empty value takes no room and the priority never shows. Wide, both are table cells. */
const shownIn = (slot: CellSlot, empty: boolean) => (empty || slot === "priority" ? "hidden @4xl:flex" : "flex");
const shortTimeline = (value: unknown) => (
  <span className="self-center text-xs whitespace-nowrap tabular-nums @4xl:hidden">{formatTimelineShort(value as TimelineValue)}</span>
);

/** One board cell (status, date or priority) with the board's own editor. */
export function MyWorkCell({ slot, item, column, ctx, onCommit }: { slot: CellSlot; item: MyWorkItem; column: Column; ctx: CellContext; onCommit(value: unknown): void }) {
  const ui = uiFor(column.type);
  const [editing, setEditing] = useState(false);
  if (column.type === "rollup") return <RollupDateCell slot={slot} item={item} column={column} ctx={ctx} />;
  if (!ui) return null;
  const value = item.values[column.id];
  const empty = value == null || value === "" || (Array.isArray(value) && value.length === 0);
  return (
    <div
      role="button"
      tabIndex={0}
      aria-label={`${column.title} for ${item.name}`}
      data-column={column.title}
      // The focus ring is an overlay above the fill.
      className={cn(CELL, NARROW[slot], "outline-none focus-visible:after:pointer-events-none focus-visible:after:absolute focus-visible:after:inset-0 focus-visible:after:ring-2 focus-visible:after:ring-inset focus-visible:after:ring-ring", shownIn(slot, empty))}
      onClick={(e) => { e.stopPropagation(); setEditing(true); }}
      // Enter or Space opens the editor; stopping here keeps the page's keyboard commands from also firing.
      onKeyDown={(e) => {
        if (e.target !== e.currentTarget || (e.key !== "Enter" && e.key !== " ")) return;
        e.preventDefault();
        e.stopPropagation();
        setEditing(true);
      }}
    >
      {column.type === "timeline" && !empty ? shortTimeline(value) : null}
      <CellBody timeline={column.type === "timeline"}><ui.Cell value={value} column={column} item={asItem(item)} ctx={ctx} /></CellBody>
      {editing && ui.Editor ? (
        <ui.Editor value={value} column={column} item={asItem(item)} ctx={ctx}
          onCommit={(next) => { setEditing(false); if (!sameValue(next, value)) onCommit(next); }} onCancel={() => setEditing(false)} />
      ) : null}
    </div>
  );
}

/** A parent's date from its subitems' Rollup: shown like the board's Timeline or Date cell, with no editor (the user
 *  changes the subitems). */
function RollupDateCell({ slot, item, column, ctx }: { slot: CellSlot; item: MyWorkItem; column: Column; ctx: CellContext }) {
  const view = rollupDateView(item, column);
  const ui = view ? uiFor(view.column.type) : undefined;
  return (
    <div
      aria-label={`${column.title} for ${item.name}`}
      data-column={column.title}
      className={cn(CELL, NARROW[slot], shownIn(slot, !view))}
    >
      {view?.column.type === "timeline" ? shortTimeline(view.value) : null}
      {view && ui ? <CellBody timeline={view.column.type === "timeline"}><ui.Cell value={view.value} column={view.column} item={asItem(item)} ctx={ctx} /></CellBody> : null}
    </div>
  );
}

/** A timeline's bar is for the wide table; on one line its short text stands in for it. */
function CellBody({ timeline, children }: { timeline: boolean; children: ReactNode }) {
  return timeline ? <div className="hidden min-w-0 flex-1 items-stretch @4xl:flex">{children}</div> : children;
}
