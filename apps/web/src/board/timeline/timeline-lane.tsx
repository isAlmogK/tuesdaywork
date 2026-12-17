"use client";

import { memo, useCallback, useRef, useState, type CSSProperties } from "react";
import type { TimelineValue } from "@/columns/date/value";
import { solidColor, solidLabelStyle } from "@/columns/shared/label-colors";
import type { Column, Item } from "@/lib/types";
import { cn } from "@/lib/utils";
import { chipLabel } from "../calendar/place";
import { formatLongDay, useOverdue } from "../calendar/month-grid";
import { openItem } from "../url-actions";
import { dayAtX, type Zoom } from "./axis";
import { BAR_HEIGHT, BAR_PADDING, barGeometry, draggedValue, drawnRange, hitArea, nameFits, sameRange, snapDays, type DragMode } from "./bars";
import { usePointerDrag, type DragPoint } from "./use-pointer-drag";

// An item's lane on the time axis: its bar, or (with no value) an empty row that draws one when dragged across.

export interface LaneProps {
  item: Item;
  /** The section's colour (the board group's, or the label's when grouped by a column), as the table's row bar. */
  color: string;
  value: TimelineValue | null;
  column: Column;
  start: string;
  zoom: Zoom;
  today: string;
  /** False for read-only columns and on phones: bars open their item and nothing drags. */
  editable: boolean;
  onCommit(itemId: string, value: TimelineValue): void;
}

/**
 * Memoised: scrolling and other rows' changes don't re-render a lane. A value compares by its days, since the view
 * parses a new object for every row whenever any item changes.
 */
export const TimelineLane = memo(Lane, (a, b) =>
  a.item === b.item && a.color === b.color && a.column === b.column && a.start === b.start && a.zoom === b.zoom &&
  a.today === b.today && a.editable === b.editable && a.onCommit === b.onCommit &&
  (a.value === b.value || (a.value !== null && b.value !== null && sameRange(a.value, b.value))));

function Lane(props: LaneProps) {
  const { item, value, start, zoom, editable, onCommit } = props;
  const [preview, setPreviewState] = useState<TimelineValue | null>(null);
  // A pointer move that snaps to the same days changes nothing: keep the same object, so React skips the render.
  const setPreview = useCallback((next: TimelineValue | null) => {
    setPreviewState((prev) => (prev && next && sameRange(prev, next) ? prev : next));
  }, []);
  const lane = useRef<HTMLDivElement>(null);
  const anchor = useRef<string | null>(null);
  const dayAt = (clientX: number) => dayAtX(clientX - (lane.current?.getBoundingClientRect().left ?? 0), start, zoom);

  // An empty row: drag across it to draw a range (desktop and tablets; not on phones or read-only columns).
  const draw = usePointerDrag(editable && !value, {
    onMove: ({ startX, x }) => {
      anchor.current ??= dayAt(startX);
      setPreview(drawnRange(anchor.current, dayAt(x)));
    },
    onEnd: ({ startX, x }) => {
      onCommit(item.id, drawnRange(anchor.current ?? dayAt(startX), dayAt(x)));
      anchor.current = null;
      setPreview(null);
    },
    onCancel: () => {
      anchor.current = null;
      setPreview(null);
    },
  });

  const shown = preview ?? value;
  return (
    <div
      ref={lane}
      data-lane={item.id}
      className={cn("relative h-full select-none", editable && !value && "cursor-crosshair")}
      {...draw.handlers}
    >
      {shown ? <Bar {...props} value={value ?? shown} shown={shown} drawing={!value} onPreview={setPreview} /> : null}
    </div>
  );
}

function Bar({ item, color, value, shown, drawing, column, start, zoom, today, editable, onCommit, onPreview }: LaneProps & {
  value: TimelineValue; shown: TimelineValue; drawing: boolean; onPreview(value: TimelineValue | null): void;
}) {
  const entry = { kind: "range" as const, item, value };
  const overdue = useOverdue(entry, column, today);
  const { left, width } = barGeometry(shown, start, zoom);
  const inside = nameFits(item.name, width);
  const hit = hitArea(width);
  const canDrag = editable && !drawing;
  const drag = (mode: DragMode) => ({
    onMove: ({ startX, x }: DragPoint) => onPreview(draggedValue(value, mode, snapDays(x - startX, zoom))),
    onEnd: ({ startX, x }: DragPoint) => {
      const next = draggedValue(value, mode, snapDays(x - startX, zoom));
      if (!sameRange(next, value)) onCommit(item.id, next);
      onPreview(null);
    },
    onCancel: () => onPreview(null),
  });
  const body = usePointerDrag(canDrag, drag("move"));
  const from = usePointerDrag(canDrag, drag("from"));
  const to = usePointerDrag(canDrag, drag("to"));
  // Ends need room: on a bar under 24px wide (a few days in Month zoom) the whole bar moves. Measured on the saved
  // range, so an end being dragged stays under the pointer (and keeps its pointer capture) as the bar shrinks.
  const ends = canDrag && barGeometry(value, start, zoom).width >= 24;

  // Overdue, the name is the overdue red, which only reads on the page's own background: the bar drops its fill and
  // keeps the group colour as a 3px edge (as the Calendar's chips).
  const style: CSSProperties = overdue
    ? { left, width, height: BAR_HEIGHT, borderLeftWidth: 3, borderLeftColor: solidColor(color) }
    : { left, width, height: BAR_HEIGHT, ...solidLabelStyle(color) };
  const nameClass = cn("truncate text-xs font-medium", overdue && "underline decoration-dotted underline-offset-4");

  return (
    <>
      <button
        type="button"
        // One string: the name, then its days (split across a hidden span, Chromium adds a stray space).
        aria-label={chipLabel(entry, formatLongDay, { overdue })}
        title={overdue ? "Overdue" : undefined}
        data-dragging={(!drawing && !sameRange(shown, value)) || undefined}
        className={cn(
          "absolute top-1/2 flex -translate-y-1/2 items-center rounded-sm text-left outline-none focus-visible:ring-2 focus-visible:ring-ring",
          overdue && "border border-grid-line bg-background text-destructive",
          canDrag ? "cursor-grab data-[dragging]:cursor-grabbing" : "cursor-pointer",
          "data-[dragging]:shadow-md",
        )}
        // Padding only around a name inside: a 4px bar (one day in Month zoom) stays 4px wide.
        style={{ ...style, paddingInline: inside ? BAR_PADDING : 0 }}
        {...body.handlers}
        onClick={() => {
          // Ask all three, so none keeps a stale answer for a later click.
          const dragged = [body, from, to].map((d) => d.wasDragged());
          if (dragged.some(Boolean)) return;
          openItem(item.id);
        }}
      >
        {/* At least 12px to click or tap, however narrow the bar looks. */}
        {hit.offset < 0 ? <span aria-hidden className="absolute inset-y-0" style={{ left: hit.offset, width: hit.width }} /> : null}
        {inside ? <span aria-hidden className={nameClass}>{item.name}</span> : null}
        {ends ? <BarEnd end="from" handlers={from.handlers} /> : null}
        {ends ? <BarEnd end="to" handlers={to.handlers} /> : null}
      </button>
      {inside ? null : (
        <span
          aria-hidden
          className={cn("pointer-events-none absolute top-1/2 -translate-y-1/2 whitespace-nowrap", nameClass, overdue ? "text-destructive" : "text-foreground")}
          style={{ left: left + width + BAR_PADDING }}
        >
          {item.name}
        </span>
      )}
    </>
  );
}

/** A bar end's resize grip: 8px, pointer only, on desktop (as the Calendar's bar ends). */
function BarEnd({ end, handlers }: { end: "from" | "to"; handlers: ReturnType<typeof usePointerDrag>["handlers"] }) {
  return (
    <span
      aria-hidden
      data-bar-end={end}
      className={cn("absolute inset-y-0 hidden w-2 cursor-ew-resize md:block pointer-coarse:hidden", end === "from" ? "left-0" : "right-0")}
      {...handlers}
    />
  );
}
