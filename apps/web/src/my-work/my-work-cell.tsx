"use client";

import { useState } from "react";
import { sameValue } from "@/board/items-store";
import { uiFor } from "@/columns/registry";
import type { CellContext } from "@/columns/types";
import type { Column } from "@/lib/types";
import { cn } from "@/lib/utils";
import { rollupDateView } from "./rollup-date";
import { asItem, type MyWorkItem } from "./types";

/** One board cell (status, date or priority) with the board's own editor. */
export function MyWorkCell({ item, column, ctx, onCommit }: { item: MyWorkItem; column: Column; ctx: CellContext; onCommit(value: unknown): void }) {
  const ui = uiFor(column.type);
  const [editing, setEditing] = useState(false);
  if (column.type === "rollup") return <RollupDateCell item={item} column={column} ctx={ctx} />;
  if (!ui) return null;
  const value = item.values[column.id];
  // Narrow, an empty status or priority would be a blank grey chip: leave it out. Wide, it's still a table cell.
  const empty = value == null || value === "" || (Array.isArray(value) && value.length === 0);
  return (
    <div
      role="button"
      tabIndex={0}
      aria-label={`${column.title} for ${item.name}`}
      data-column={column.title}
      // Wide, a table cell: the status or priority fill reaches its edges. Narrow, a chip on the row's second line
      // (muted when empty). The focus ring is an overlay above the fill either way.
      className={cn("relative h-6 min-w-12 items-stretch overflow-hidden rounded-sm bg-muted outline-none focus-visible:after:pointer-events-none focus-visible:after:absolute focus-visible:after:inset-0 focus-visible:after:ring-2 focus-visible:after:ring-inset focus-visible:after:ring-ring @4xl:h-auto @4xl:min-w-0 @4xl:overflow-visible @4xl:rounded-none @4xl:border-l @4xl:border-grid-line @4xl:bg-transparent", empty ? "hidden @4xl:flex" : "flex")}
      onClick={(e) => { e.stopPropagation(); setEditing(true); }}
      // Enter or Space opens the editor; stopping here keeps the page's keyboard commands from also firing.
      onKeyDown={(e) => {
        if (e.target !== e.currentTarget || (e.key !== "Enter" && e.key !== " ")) return;
        e.preventDefault();
        e.stopPropagation();
        setEditing(true);
      }}
    >
      <ui.Cell value={value} column={column} item={asItem(item)} ctx={ctx} />
      {editing && ui.Editor ? (
        <ui.Editor value={value} column={column} item={asItem(item)} ctx={ctx}
          onCommit={(next) => { setEditing(false); if (!sameValue(next, value)) onCommit(next); }} onCancel={() => setEditing(false)} />
      ) : null}
    </div>
  );
}

/** A parent's date from its subitems' Rollup: shown like the board's Timeline or Date cell, with no editor (the user
 *  changes the subitems). */
function RollupDateCell({ item, column, ctx }: { item: MyWorkItem; column: Column; ctx: CellContext }) {
  const view = rollupDateView(item, column);
  const ui = view ? uiFor(view.column.type) : undefined;
  return (
    <div
      aria-label={`${column.title} for ${item.name}`}
      data-column={column.title}
      className={cn("relative h-6 min-w-12 items-stretch overflow-hidden rounded-sm bg-muted @4xl:h-auto @4xl:min-w-0 @4xl:overflow-visible @4xl:rounded-none @4xl:border-l @4xl:border-grid-line @4xl:bg-transparent", view ? "flex" : "hidden @4xl:flex")}
    >
      {view && ui ? <ui.Cell value={view.value} column={view.column} item={asItem(item)} ctx={ctx} /> : null}
    </div>
  );
}
