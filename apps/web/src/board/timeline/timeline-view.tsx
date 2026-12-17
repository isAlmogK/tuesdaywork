"use client";

import { useVirtualizer } from "@tanstack/react-virtual";
import { ChevronDownIcon, ChevronRightIcon } from "lucide-react";
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { COLUMN_META, isReadOnlyColumn } from "@/columns/meta";
import type { TimelineValue } from "@/columns/date/value";
import { accentColor } from "@/columns/shared/label-colors";
import { BoardArt } from "@/components/empty-art";
import { EmptyState } from "@/components/empty-state";
import { Button } from "@/components/ui/button";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import { toIsoDay } from "@/lib/days";
import type { Group } from "@/lib/types";
import { usePhone } from "@/lib/use-phone";
import { cn } from "@/lib/utils";
import { useBoardApi } from "../board-context";
import { GroupBar } from "../table/group-bar";
import { HEADER_HEIGHT, NAME_WIDTH, STICKY_EDGE } from "../table/layout";
import { uniqueTitle } from "../table/unique-title";
import { openItem } from "../url-actions";
import { useCollapsedGroups } from "../use-collapsed-groups";
import type { Section } from "../view/group-by";
import { EMPTY_VIEW } from "../view/types";
import { useView } from "../view/view-context";
import { axisRange, axisTicks, axisWidth, DAY_WIDTH, dayAtX, dayX, DEFAULT_ZOOM, ZOOM_LABELS, ZOOMS, type Tick, type Zoom } from "./axis";
import { timelineValue } from "./bars";
import { timelineColumn } from "./column";
import { TIMELINE_ROW_HEIGHT, timelineRows, type TimelineRow } from "./rows";
import { TimelineLane } from "./timeline-lane";
import { useRestoreTimeline, useTimelineUrl } from "./use-timeline";

/** The name column on phones (spec "Mobile"): 160px instead of the table's 320px. */
const PHONE_NAME_WIDTH = 160;
/** Header labels this far outside the visible part of the axis are drawn too, so a quick scroll shows no gap. */
const OVERSCAN = 400;
/** The first shown day goes into the URL once scrolling has settled. */
const SETTLE_MS = 300;

/**
 * The board's Timeline view (spec "Timeline (Gantt)"): the table's sections with each top-level item's Timeline value
 * as a bar on a Day, Week or Month axis. `sections` come from the view (search, Person, Filter, Sort and Group by
 * apply; Hide doesn't). The right side scrolls sideways inside the view, under a sticky name column.
 */
export function TimelineView({ sections }: { sections: Section[] }) {
  const api = useBoardApi();
  const { setView } = useView();
  const url = useTimelineUrl();
  useRestoreTimeline();
  const phone = usePhone();
  const today = toIsoDay(new Date());
  const zoom = url.zoom ?? DEFAULT_ZOOM;
  const column = timelineColumn(api.itemColumns, url.cal);
  const nameWidth = phone ? PHONE_NAME_WIDTH : NAME_WIDTH;
  const { collapsed, toggle: toggleGroup } = useCollapsedGroups();
  const scrollRef = useRef<HTMLDivElement>(null);

  const rows = useMemo(() => timelineRows(sections, collapsed), [sections, collapsed]);
  const values = useMemo(() => {
    const map = new Map<string, TimelineValue>();
    if (!column) return map;
    for (const section of sections) {
      for (const item of section.items) {
        const value = timelineValue(item.values[column.id]);
        if (value) map.set(item.id, value);
      }
    }
    return map;
  }, [sections, column]);
  const range = useMemo(() => axisRange({ today, from: url.from, values: [...values.values()], zoom }), [today, url.from, values, zoom]);
  const width = axisWidth(range, zoom);
  const ticks = useMemo(() => axisTicks(range, zoom), [range, zoom]);

  const virtualizer = useVirtualizer({
    count: rows.length,
    getScrollElement: () => scrollRef.current,
    estimateSize: (index) => TIMELINE_ROW_HEIGHT[rows[index]!.kind],
    getItemKey: (index) => rows[index]!.key,
    overscan: 12,
    scrollMargin: HEADER_HEIGHT,
  });

  // The visible part of the axis (x from the axis's first day), for the header labels and grid lines.
  const [visible, setVisible] = useState({ left: 0, width: 0 });
  // The day at the left edge: kept while zoom changes or the axis grows, and written to the URL once scrolling stops.
  const anchor = useRef<string | null>(url.from);
  const written = useRef<string | null>(url.from);
  const quiet = useRef(false);
  const settle = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const { set } = url;
  const { updateItem } = api;
  const columnId = column?.id;
  // Stable, so the memoised lanes don't re-render when the view does.
  const commit = useCallback((itemId: string, value: TimelineValue) => {
    if (columnId) updateItem(itemId, { values: { [columnId]: value } });
  }, [updateItem, columnId]);

  const measure = useCallback(() => {
    const el = scrollRef.current;
    if (!el) return;
    const left = el.scrollLeft;
    const visibleWidth = Math.max(0, el.clientWidth - nameWidth);
    // Vertical scrolling changes neither: keep the same object, so the view doesn't re-render for it.
    setVisible((prev) => (prev.left === left && prev.width === visibleWidth ? prev : { left, width: visibleWidth }));
  }, [nameWidth]);

  /** Scrolls so `day` is at the left edge (or today a third of the way in); `quietly` doesn't write the URL. */
  const scrollTo = useCallback((day: string | null, quietly: boolean) => {
    const el = scrollRef.current;
    if (!el) return;
    const target = day
      ? dayX(day, range.start, zoom)
      : Math.max(0, dayX(today, range.start, zoom) - Math.round((el.clientWidth - nameWidth) / 3));
    const before = el.scrollLeft;
    quiet.current = quietly;
    el.scrollLeft = target;
    if (el.scrollLeft === before) quiet.current = false;
    anchor.current = dayAtX(el.scrollLeft, range.start, zoom);
    measure();
  }, [range.start, zoom, today, nameWidth, measure]);

  // On open, a new zoom or a grown axis: the same day stays at the left edge (today when there is none yet).
  useLayoutEffect(() => {
    scrollTo(anchor.current, true);
  }, [scrollTo, column?.id]);

  // A first day that arrives from elsewhere (the restored one, a pasted link) scrolls there.
  useEffect(() => {
    if (!url.from || url.from === written.current) return;
    written.current = url.from;
    anchor.current = url.from;
    scrollTo(url.from, true);
  }, [url.from, scrollTo]);

  useEffect(() => {
    const el = scrollRef.current;
    if (!el) return;
    const observer = new ResizeObserver(measure);
    observer.observe(el);
    return () => {
      observer.disconnect();
      clearTimeout(settle.current);
    };
  }, [measure]);

  const onScroll = () => {
    const el = scrollRef.current;
    if (!el) return;
    measure();
    anchor.current = dayAtX(el.scrollLeft, range.start, zoom);
    if (quiet.current) {
      quiet.current = false;
      return;
    }
    clearTimeout(settle.current);
    settle.current = setTimeout(() => {
      const day = anchor.current;
      if (!day || day === written.current) return;
      written.current = day;
      set({ from: day });
    }, SETTLE_MS);
  };

  if (!column) {
    const titles = api.itemColumns.map((c) => c.title);
    return (
      <EmptyState art={<BoardArt />} message="This board has no Timeline column." hint="Add one to plan the items across days.">
        <Button variant="outline" onClick={() => void api.createColumn({ scope: "item", type: "timeline", title: uniqueTitle(titles, COLUMN_META.timeline.label) })}>
          Add a Timeline column
        </Button>
      </EmptyState>
    );
  }
  if (api.board.groups.length === 0) {
    return (
      <EmptyState art={<BoardArt />} message="This board has no groups yet." hint="Groups hold the board's items, like weeks or stages.">
        <Button variant="outline" onClick={() => void api.createGroup("New group")}>New group</Button>
      </EmptyState>
    );
  }

  const editable = !phone && !isReadOnlyColumn(column);
  const inView = (t: Tick) => t.x + t.width >= visible.left - OVERSCAN && t.x <= visible.left + visible.width + OVERSCAN;
  const minor = ticks.minor.filter(inView);
  const major = ticks.major.filter(inView);
  const todayX = dayX(today, range.start, zoom) + Math.floor(DAY_WIDTH[zoom] / 2);
  const showToday = today >= range.start && today <= range.end;
  const height = HEADER_HEIGHT + virtualizer.getTotalSize();

  const setZoom = (next: Zoom) => {
    if (next !== zoom) set({ zoom: next });
  };

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <div className="flex h-12 shrink-0 items-center gap-1 border-b px-4 md:px-8">
        <Button size="sm" variant="outline" className="pointer-coarse:h-11" onClick={() => scrollTo(null, false)}>Today</Button>
        <div role="group" aria-label="Zoom" className="ml-auto flex shrink-0 items-center gap-0.5 rounded-md border p-0.5">
          {ZOOMS.map((z) => (
            <Button
              key={z}
              size="xs"
              variant={z === zoom ? "secondary" : "ghost"}
              aria-pressed={z === zoom}
              className="pointer-coarse:h-11 pointer-coarse:px-3"
              onClick={() => setZoom(z)}
            >
              {ZOOM_LABELS[z]}
            </Button>
          ))}
        </div>
      </div>
      <div
        ref={scrollRef}
        role="region"
        aria-label="Timeline"
        // Focusable, so the arrow keys scroll it sideways without a mouse.
        tabIndex={0}
        data-scrolled-x={visible.left > 0 || undefined}
        onScroll={onScroll}
        // From md the view starts 32px in, as the table does (a margin, so nothing slides into the gutter).
        className="group/grid relative min-h-0 flex-1 overflow-auto outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring md:ml-8"
      >
        <div className="relative" style={{ width: nameWidth + width, height }}>
          {/* Grid lines behind the rows: the sticky names and the group headers cover them. */}
          <div aria-hidden className="pointer-events-none absolute inset-y-0" style={{ left: nameWidth, width }}>
            {minor.map((t) => <span key={t.key} className="absolute inset-y-0 w-px bg-grid-line" style={{ left: t.x }} />)}
          </div>
          <AxisHeader nameWidth={nameWidth} width={width} major={major} minor={minor} today={zoom === "day" ? today : null} />
          {rows.length === 0 ? (
            <div className="sticky left-0" style={{ width: Math.min(nameWidth + width, nameWidth + visible.width) }}>
              <EmptyState message="No items match this view.">
                <Button size="sm" variant="outline" onClick={() => setView(EMPTY_VIEW)}>Clear view</Button>
              </EmptyState>
            </div>
          ) : null}
          {virtualizer.getVirtualItems().map((v) => {
            const row = rows[v.index]!;
            return (
              <div key={v.key} className="absolute left-0 top-0 w-full" style={{ height: v.size, transform: `translateY(${v.start}px)` }}>
                {row.kind === "group" ? (
                  <GroupRow row={row} nameWidth={nameWidth} onToggle={() => toggleGroup(row.group.id)} />
                ) : (
                  <div className="group/row flex h-full border-b border-grid-line">
                    <NameCell row={row} width={nameWidth} />
                    <div className="min-w-0 flex-1">
                      <TimelineLane
                        item={row.item}
                        color={row.group.color}
                        value={values.get(row.item.id) ?? null}
                        column={column}
                        start={range.start}
                        zoom={zoom}
                        today={today}
                        editable={editable}
                        onCommit={commit}
                      />
                    </div>
                  </div>
                )}
              </div>
            );
          })}
          {/* Today's line runs over the rows (bars included), cut where the sticky names start. */}
          {showToday ? (
            <div
              aria-hidden
              className="pointer-events-none absolute inset-y-0 z-[2]"
              style={{ left: nameWidth, width, clipPath: `inset(0 0 0 ${visible.left}px)` }}
            >
              <span data-today className="absolute inset-y-0 w-px bg-primary" style={{ left: todayX }} />
            </div>
          ) : null}
        </div>
      </div>
    </div>
  );
}

/**
 * Two 20px rows: months over days or weeks (years over months in Month zoom); the corner stays put. In Day zoom
 * today's number is in the primary colour (the line under it would cross the number).
 */
function AxisHeader({ nameWidth, width, major, minor, today }: { nameWidth: number; width: number; major: Tick[]; minor: Tick[]; today: string | null }) {
  return (
    <div
      aria-hidden
      className="sticky top-0 z-[3] flex border-b border-grid-line bg-header-bg text-xs font-medium text-muted-foreground"
      style={{ height: HEADER_HEIGHT, width: nameWidth + width }}
    >
      <div className={cn("sticky left-0 z-[1] flex shrink-0 items-center border-r border-grid-line bg-header-bg pl-4", STICKY_EDGE)} style={{ width: nameWidth }}>
        Item
      </div>
      <div className="relative shrink-0" style={{ width }}>
        {major.map((t) => (
          <span key={t.key} className="absolute top-0 flex h-5 items-center border-l border-grid-line" style={{ left: t.x, width: t.width }}>
            {/* The month (or year) name stays in view while its span scrolls past. */}
            <span className="sticky truncate px-1.5 text-foreground" style={{ left: nameWidth }}>{t.label}</span>
          </span>
        ))}
        {minor.map((t) => (
          <span
            key={t.key}
            className={cn(
              "absolute bottom-0 flex h-5 items-center justify-center overflow-hidden border-l border-grid-line tabular-nums",
              t.key === today ? "font-semibold text-primary" : !t.muted && "text-foreground",
            )}
            style={{ left: t.x, width: t.width }}
          >
            {t.label}
          </span>
        ))}
      </div>
    </div>
  );
}

/** The section header: collapse, the name in the group colour and the item count, stuck to the left edge. */
function GroupRow({ row, nameWidth, onToggle }: { row: Extract<TimelineRow, { kind: "group" }>; nameWidth: number; onToggle(): void }) {
  const color = accentColor(row.group.color);
  const label = row.collapsed ? `Expand ${row.group.name}` : `Collapse ${row.group.name}`;
  return (
    <div className="flex h-full items-end bg-background pb-1.5">
      <div className="sticky left-0 flex min-w-0 items-center gap-1.5 pl-2" style={{ color, maxWidth: Math.max(nameWidth, 320) }}>
        <Tooltip>
          <TooltipTrigger asChild>
            <Button size="icon-xs" variant="ghost" aria-label={label} aria-expanded={!row.collapsed} className="pointer-coarse:size-11" style={{ color }} onClick={onToggle}>
              {row.collapsed ? <ChevronRightIcon /> : <ChevronDownIcon />}
            </Button>
          </TooltipTrigger>
          <TooltipContent>{label}</TooltipContent>
        </Tooltip>
        <GroupName group={row.group} />
        <span className="shrink-0 text-xs tabular-nums text-muted-foreground">{row.count} {row.count === 1 ? "item" : "items"}</span>
      </div>
    </div>
  );
}

function GroupName({ group }: { group: Group }) {
  return <h3 className="truncate text-sm font-semibold">{group.name}</h3>;
}

/** The sticky name cell: the group bar, then the item's name, which opens the item (the keyboard way to it). */
function NameCell({ row, width }: { row: Extract<TimelineRow, { kind: "item" }>; width: number }) {
  return (
    <div
      className={cn("sticky left-0 z-[1] flex h-full shrink-0 items-center border-r border-grid-line bg-background pl-3 pr-2 group-hover/row:bg-row-hover", STICKY_EDGE)}
      style={{ width }}
    >
      <GroupBar color={row.group.color} />
      <button
        type="button"
        className="h-full min-w-0 flex-1 truncate rounded-sm px-1 text-left text-sm outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring"
        onClick={() => openItem(row.item.id)}
      >
        {row.item.name}
      </button>
    </div>
  );
}
