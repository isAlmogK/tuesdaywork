"use client";

import { DragDropProvider, DragOverlay, PointerSensor, type DragEndEvent, type DragMoveEvent, type DragStartEvent } from "@dnd-kit/react";
import { defaultRangeExtractor, useVirtualizer, type Range } from "@tanstack/react-virtual";
import { GripVerticalIcon } from "lucide-react";
import {
  useCallback, useEffect, useId, useImperativeHandle, useMemo, useRef, useState, type CSSProperties, type KeyboardEvent,
  type ReactNode, type RefObject,
} from "react";
import { BoardArt } from "@/components/empty-art";
import { EmptyState } from "@/components/empty-state";
import { Button } from "@/components/ui/button";
import type { Column, Item } from "@/lib/types";
import { useBoardApi } from "../board-context";
import { isTempId } from "../items-store";
import { newItemTarget } from "../new-item";
import { ROW_HEIGHT, buildRows, type Row } from "../rows";
import { useSelection } from "../selection-context";
import { useCollapsedGroups } from "../use-collapsed-groups";
import { canMoveItems, moveTarget, type Section } from "../view/group-by";
import { EMPTY_VIEW } from "../view/types";
import { useView } from "../view/view-context";
import { AddItemRow } from "./add-item-row";
import { cellDomId, type Cursor, type GridState } from "./cursor";
import { firstCursor, isNavKey, moveCursor } from "./grid-nav";
import { GroupHeaderRow } from "./group-header-row";
import { groupDragId, groupDropTarget, groupStep, type GroupDropSpot } from "./group-order";
import { HeaderRow } from "./header-row";
import { ItemRow } from "./item-row";
import { HEADER_HEIGHT, SUBITEM_INDENT, columnTemplate } from "./layout";
import {
  RowDragContext, displayedIds, draggedIds, dropPositions, dropTarget, siblingIndex, type DropBar as Bar, type DropSpot,
  type RowDragApi, type Side,
} from "./row-drag";
import { checkRow, extendTo, itemsLabel, prune, setItems, type SelectableRows } from "./selection";
import { SummaryRow } from "./summary-row";

/** The bulk bar's height and its gap above the panel's edge, with a little air. */
const BULK_BAR_ROOM = 80;
/** Rows are picked up by the pointer only (a module constant: a new array each render would rebind the sensors). */
const SENSORS = [PointerSensor];
const NONE: ReadonlySet<string> = new Set();
const byPosition = (a: { position: number }, b: { position: number }) => a.position - b.position;

/**
 * The rows a drag picked up (top-level item ids in display order), the source row's key, and what the chip says.
 * groupId: a whole group is dragged instead, and ids is empty.
 */
interface RowDrag { ids: string[]; key: string; label: string; groupId?: string }

function toggleIn(set: ReadonlySet<string>, id: string): ReadonlySet<string> {
  const next = new Set(set);
  if (next.has(id)) next.delete(id);
  else next.add(id);
  return next;
}

/** columns and subColumns are the visible ones (hidden columns already removed). renameItemId: open that item's name (New item). */
export function BoardTable({ sections, subitems, columns, subColumns, renameItemId, onRenameStarted }: {
  sections: Section[]; subitems: ReadonlyMap<string, Item[]>; columns: Column[]; subColumns: Column[];
  renameItemId: string | null; onRenameStarted(): void;
}) {
  const api = useBoardApi();
  const { collapsed, toggle: toggleGroup } = useCollapsedGroups();
  const [expanded, setExpanded] = useState<ReadonlySet<string>>(() => new Set());
  const [cursor, setCursor] = useState<Cursor | null>(null);
  const [editing, setEditing] = useState(false);
  const scrollRef = useRef<HTMLDivElement>(null);
  const { setView, groupBy, view } = useView();
  // The sticky name column shows its edge shadow only while the table is scrolled sideways.
  const [scrolledX, setScrolledX] = useState(false);
  const { selection, set: setSelection, clear: clearSelection } = useSelection();

  // Empty sections from a column (a label nobody uses) are noise in the table; the kanban keeps them as lanes.
  const rows = useMemo(
    () => buildRows({
      sections: sections.filter((s) => !s.virtual || s.items.length > 0), subitems, collapsed, expanded,
      addTarget: (section) => newItemTarget(groupBy, section, { groups: api.board.groups, columns: api.itemColumns }),
    }),
    [sections, subitems, collapsed, expanded, groupBy, api.board.groups, api.itemColumns],
  );
  // Selectable rows: the items and the subitems on screen, in display order (Shift-click ranges over these), and each
  // section's items (its checkbox selects them, folded or not).
  const selectable = useMemo<SelectableRows>(() => {
    const ids = (depth: 0 | 1) => rows.flatMap((r) => (r.kind === "item" && r.depth === depth && !isTempId(r.item.id) ? [r.item.id] : []));
    return { items: ids(0), subitems: ids(1) };
  }, [rows]);
  const sectionIds = useMemo(
    () => new Map(sections.map((s) => [s.group.id, s.items.filter((i) => !isTempId(i.id)).map((i) => i.id)])),
    [sections],
  );
  // Callbacks read the latest selection and rows from refs, so they stay the same and rows don't re-render.
  const selectionRef = useRef(selection);
  selectionRef.current = selection;
  const selectableRef = useRef(selectable);
  selectableRef.current = selectable;
  const onCheck = useCallback((itemId: string, range: boolean) => {
    setSelection(checkRow(selectionRef.current, selectableRef.current, itemId, range));
  }, [setSelection]);

  // Rows that are gone (deleted, or a refresh without them) leave the selection.
  useEffect(() => {
    const current = selectionRef.current;
    if (current.ids.size === 0) return;
    // Rows the view no longer shows (deleted, hidden by a filter or a search, or a folded parent's subitems) leave the
    // selection: a bulk action must never reach a row that isn't on screen.
    const shown = new Set([...[...sectionIds.values()].flat(), ...selectable.subitems]);
    const next = prune(current, shown);
    if (next !== current) setSelection(next);
  }, [sectionIds, selectable, setSelection]);

  // After a bulk action the selection clears and the bar's buttons go, taking focus with them: the grid takes it back.
  const hadSelection = useRef(false);
  useEffect(() => {
    const has = selection.ids.size > 0;
    const cleared = hadSelection.current && !has;
    hadSelection.current = has;
    if (!cleared) return;
    const timer = window.setTimeout(() => {
      if (document.activeElement === null || document.activeElement === document.body) scrollRef.current?.focus({ preventScroll: true });
    }, 80);
    return () => window.clearTimeout(timer);
  }, [selection]);

  const itemLayout = useMemo(() => columnTemplate(columns), [columns]);
  const subLayout = useMemo(() => columnTemplate(subColumns), [subColumns]);

  // Dragging rows: within and between the board's groups, or between a status-like column's sections (as the kanban).
  const reorder = groupBy.kind === "groups";
  const dragEnabled = reorder || canMoveItems(groupBy, api.itemColumns);
  const blocked = view.sorts.length > 0 ? "Clear the sort to reorder" : null;
  // Set once when a drag starts and once when it ends. Where it would land is not state: the bar keeps its own, so a
  // pointer move re-renders the bar alone.
  const [drag, setDrag] = useState<RowDrag | null>(null);
  const dragRef = useRef<RowDrag | null>(null);
  const pointerRef = useRef<{ x: number; y: number } | null>(null);
  const barRef = useRef<((y: number | null) => void) | null>(null);
  const rowsRef = useRef(rows);
  rowsRef.current = rows;
  const dimmed = useMemo(() => new Set(drag?.ids), [drag]);
  // Top-level items in display order, folded sections included: a dragged selection keeps this order.
  const displayOrder = useMemo(() => sections.flatMap((s) => s.items.map((i) => i.id)), [sections]);
  // The dragged row stays rendered while the grid scrolls it out of view, so the drag (held by its handle) goes on.
  const keepIndex = useMemo(() => (drag ? rows.findIndex((r) => r.key === drag.key) : -1), [drag, rows]);
  const rangeExtractor = useCallback((range: Range) => {
    const indexes = defaultRangeExtractor(range);
    return keepIndex < 0 || indexes.includes(keepIndex) ? indexes : [...indexes, keepIndex].sort((x, y) => x - y);
  }, [keepIndex]);

  const virtualizer = useVirtualizer({
    count: rows.length,
    getScrollElement: () => scrollRef.current,
    estimateSize: (index) => ROW_HEIGHT[rows[index]!.kind],
    getItemKey: (index) => rows[index]!.key,
    overscan: 12,
    scrollMargin: HEADER_HEIGHT,
    rangeExtractor,
  });

  /** Grouped by a column: the values a drop on that section sets, on the rows whose value differs; null when none. */
  const sectionChange = (groupId: string, ids: string[]) => {
    const section = sections.find((s) => s.group.id === groupId);
    const move = section ? moveTarget(groupBy, section, api.itemColumns) : null;
    if (move?.kind !== "value") return null;
    const changed = ids.filter((id) => (api.itemsById[id]?.values[move.columnId] ?? null) !== move.value);
    return changed.length ? { changed, values: { [move.columnId]: move.value } } : null;
  };

  /**
   * The row under the pointer and which half of it. The row under it comes from the rows' measured offsets, not
   * from rendered drop targets, so it holds while the virtualiser swaps rows in and out as the grid scrolls.
   */
  const rowUnderPointer = (): { key: string; side: Side } | null => {
    const el = scrollRef.current;
    const pointer = pointerRef.current;
    if (!el || !pointer) return null;
    const box = el.getBoundingClientRect();
    if (pointer.x < box.left || pointer.x > box.right || pointer.y < box.top || pointer.y > box.bottom) return null;
    // Under the sticky column header: the first row below it.
    const offset = el.scrollTop + Math.max(pointer.y - box.top, HEADER_HEIGHT);
    const hit = virtualizer.getVirtualItemForOffset(offset);
    const row = hit ? rowsRef.current[hit.index] : undefined;
    if (!hit || !row) return null;
    return { key: row.key, side: offset < hit.start + hit.size / 2 ? "before" : "after" };
  };

  /** Where the dragged rows would land under the pointer. */
  const locate = (): DropSpot | null => {
    const over = rowUnderPointer();
    const current = dragRef.current;
    if (!over || !current) return null;
    const spot = dropTarget(rowsRef.current, over.key, over.side, new Set(current.ids), !reorder);
    // Grouped by a column, a section takes a drop only when it would change a dragged row's value.
    return spot && (reorder || sectionChange(spot.groupId, current.ids)) ? spot : null;
  };

  /** Where the dragged group would land under the pointer. */
  const locateGroup = (groupId: string): GroupDropSpot | null => {
    const over = rowUnderPointer();
    return over ? groupDropTarget(rowsRef.current, over.key, over.side, groupId) : null;
  };

  const showDrop = () => {
    const groupId = dragRef.current?.groupId;
    const bar: Bar | undefined = (groupId ? locateGroup(groupId) : locate())?.bar;
    const index = bar ? rowsRef.current.findIndex((r) => r.key === bar.key) : -1;
    const measured = index >= 0 ? virtualizer.measurementsCache[index] : undefined;
    barRef.current?.(bar && measured ? (bar.edge === "top" ? measured.start : measured.end) - HEADER_HEIGHT : null);
  };

  /** Moves `ids` to a slot of a group as displayed (DropSpot's index), keeping rows a filter hides where they are. */
  const moveToSlot = (spot: Pick<DropSpot, "groupId" | "index" | "end">, ids: string[]) => {
    const dragged = new Set(ids);
    const siblings = api.items.filter((i) => i.groupId === spot.groupId && !i.parentId && !dragged.has(i.id)).sort(byPosition);
    const index = siblingIndex(displayedIds(rowsRef.current, spot.groupId, dragged), siblings, spot.index, spot.end);
    void api.moveItemsTo(ids, spot.groupId, dropPositions(siblings, index, ids.length));
  };
  const moveToSlotRef = useRef(moveToSlot);
  moveToSlotRef.current = moveToSlot;

  function onDragStart(event: DragStartEvent) {
    const id = String(event.operation.source?.id ?? "");
    const pick = (next: RowDrag) => {
      dragRef.current = next;
      setDrag(next);
    };
    const group = api.board.groups.find((g) => groupDragId(g.id) === id);
    if (group) return pick({ ids: [], key: id, label: group.name, groupId: group.id });
    const item = api.itemsById[id];
    if (!item) return;
    const ids = draggedIds(id, selectionRef.current.ids, displayOrder);
    pick({ ids, key: `i:${id}`, label: ids.length === 1 ? item.name : itemsLabel(ids.length) });
  }

  function onDragMove(event: DragMoveEvent) {
    const { x, y } = event.operation.position.current;
    pointerRef.current = { x, y };
    showDrop();
  }

  function onDragEnd(event: DragEndEvent) {
    const current = dragRef.current;
    // Where it was let go (moves are batched per frame, so the last one may not have been seen).
    const { x, y } = event.operation.position.current;
    pointerRef.current = { x, y };
    const groupId = dragRef.current?.groupId;
    const groupSpot = groupId && !event.canceled ? locateGroup(groupId) : null;
    const spot = event.canceled || groupId ? null : locate();
    dragRef.current = null;
    pointerRef.current = null;
    setDrag(null);
    barRef.current?.(null);
    if (groupId && groupSpot) return void api.moveGroup(groupId, groupSpot.anchor);
    if (!current || !spot) return;
    if (reorder) return moveToSlot(spot, current.ids);
    const change = sectionChange(spot.groupId, current.ids);
    if (!change) return;
    if (change.changed.length === 1) api.updateItem(change.changed[0]!, { values: change.values });
    else void api.bulkUpdate(change.changed, change.values);
  }

  // Move up and Move down in the row menu: one step among the group's rows as shown.
  const hintId = useId();
  const rowDrag = useMemo<RowDragApi>(() => {
    const place = (itemId: string, step: -1 | 1) => {
      const row = rowsRef.current.find((r) => r.key === `i:${itemId}`);
      if (blocked || !reorder || row?.kind !== "item" || row.depth !== 0) return null;
      const shown = displayedIds(rowsRef.current, row.group.id, NONE);
      const at = shown.indexOf(itemId);
      return at >= 0 && at + step >= 0 && at + step < shown.length ? { groupId: row.group.id, index: at + step } : null;
    };
    return {
      enabled: dragEnabled, reorder, blocked, hintId,
      canStep: (itemId, step) => place(itemId, step) !== null,
      step: (itemId, step) => {
        const slot = place(itemId, step);
        if (slot) moveToSlotRef.current(slot, [itemId]);
      },
    };
  }, [dragEnabled, reorder, blocked, hintId]);

  // Marks the first commit that has board rows in it; the performance e2e test reads it. The virtualizer
  // renders no rows until it has measured the scroll element, so wait for rows rather than for the mount.
  const hasRows = virtualizer.getVirtualItems().length > 0;
  useEffect(() => {
    if (hasRows && performance.getEntriesByName("board-rows-rendered").length === 0) performance.mark("board-rows-rendered");
  }, [hasRows]);

  // New item: once the saved row is on screen, select it and open its name. A collapsed board group opens first.
  // When a filter hides the new item, it is added but nothing opens.
  useEffect(() => {
    if (!renameItemId) return;
    const groupId = api.itemsById[renameItemId]?.groupId;
    if (groupId && collapsed.has(groupId)) {
      toggleGroup(groupId);
      return;
    }
    const rowKey = `i:${renameItemId}`;
    const index = rows.findIndex((r) => r.key === rowKey);
    if (index < 0) return;
    virtualizer.scrollToIndex(index, { align: "auto" });
    setCursor({ rowKey, col: 0 });
    setEditing(true);
    onRenameStarted();
  }, [renameItemId, rows]);

  const gridId = useId();
  const focusGrid = () => scrollRef.current?.focus({ preventScroll: true });
  // One object per cursor change, so a row re-renders when the cursor or its own checkbox changes, not on every render.
  const grid = useMemo<GridState>(() => ({
    cellId: (rowKey, col) => cellDomId(gridId, rowKey, col),
    cursor,
    editing,
    select: (next) => {
      setCursor(next);
      setEditing(false);
      focusGrid();
    },
    startEdit: (next) => {
      setCursor(next);
      setEditing(true);
    },
    stopEdit: () => {
      setEditing(false);
      focusGrid();
    },
  }), [gridId, cursor, editing]);
  const toggleExpand = useCallback((itemId: string) => setExpanded((s) => toggleIn(s, itemId)), []);
  const colCount = (row: Row) => (row.kind === "item" ? 1 + (row.depth === 0 ? columns.length : subColumns.length) : 1);

  /** The item id of a selectable row (a saved item or subitem), or null. */
  const selectableId = (rowKey: string): string | null => {
    const row = rows.find((r) => r.key === rowKey);
    return row?.kind === "item" && !isTempId(row.item.id) ? row.item.id : null;
  };

  // Arrow keys move, Enter edits (editors handle Esc themselves), x selects the active row, Shift+↑/↓ select as the
  // cursor moves, and Esc clears the selection, then the cursor.
  function onKeyDown(event: KeyboardEvent<HTMLDivElement>) {
    // Esc on a row's or a group's checkbox clears the selection too: that is where focus sits right after ticking one.
    if (event.key === "Escape" && !editing && !dragRef.current && selection.ids.size > 0
      && event.target !== event.currentTarget && (event.target as HTMLElement).closest('[role="checkbox"]')) {
      clearSelection();
      return;
    }
    // While rows are dragged, Esc belongs to the drag (it cancels it) and leaves the selection and cursor alone.
    if (editing || dragRef.current || event.target !== event.currentTarget) return;
    if (isNavKey(event.key)) {
      event.preventDefault();
      const next = cursor ? moveCursor(rows, cursor, event.key, colCount) : firstCursor(rows);
      if (!next) return;
      if (event.shiftKey && cursor && (event.key === "ArrowDown" || event.key === "ArrowUp")) {
        const ids = [selectableId(cursor.rowKey), selectableId(next.rowKey)].filter((id): id is string => id !== null);
        setSelection(extendTo(selection, selectable, ids));
      }
      setCursor(next);
      const index = rows.findIndex((r) => r.key === next.rowKey);
      if (index >= 0) virtualizer.scrollToIndex(index, { align: "auto" });
    } else if (event.key === "Enter" && cursor) {
      event.preventDefault();
      setEditing(true);
    } else if (event.key === "x" && !event.metaKey && !event.ctrlKey && !event.altKey && cursor) {
      const id = selectableId(cursor.rowKey);
      if (!id) return;
      event.preventDefault();
      setSelection(checkRow(selection, selectable, id, false));
    } else if (event.key === "Escape") {
      if (selection.ids.size > 0) clearSelection();
      else setCursor(null);
    }
  }

  const groupChecked = (groupId: string): boolean | "indeterminate" | null => {
    const ids = sectionIds.get(groupId) ?? [];
    if (ids.length === 0) return null;
    let n = 0;
    for (const id of ids) if (selection.ids.has(id)) n++;
    return n === 0 ? false : n === ids.length ? true : "indeterminate";
  };

  const renderRow = (row: Row) => {
    switch (row.kind) {
      case "group": {
        const checked = groupChecked(row.group.id);
        return (
          <GroupHeaderRow
            group={row.group} count={row.count} collapsed={row.collapsed} virtual={row.virtual} checked={checked}
            steps={{
              up: groupStep(rows, row.group.id, -1) !== null,
              down: groupStep(rows, row.group.id, 1) !== null,
              run: (step) => {
                const anchor = groupStep(rows, row.group.id, step);
                if (anchor) void api.moveGroup(row.group.id, anchor);
              },
            }}
            onCheck={() => setSelection(setItems(selection, selectable, sectionIds.get(row.group.id) ?? [], checked !== true))}
            onToggle={() => toggleGroup(row.group.id)}
          />
        );
      }
      case "item":
        return row.depth === 0 ? (
          <ItemRow
            row={row} columns={columns} template={itemLayout.template} grid={grid} checked={selection.ids.has(row.item.id)}
            dimmed={dimmed.has(row.item.id)} onCheck={onCheck} onToggleExpand={toggleExpand}
          />
        ) : (
          <SubitemBlock>
            <ItemRow
              row={row} columns={subColumns} template={subLayout.template} grid={grid} checked={selection.ids.has(row.item.id)}
              onCheck={onCheck} onToggleExpand={toggleExpand}
            />
          </SubitemBlock>
        );
      case "subitem-header":
        return <SubitemBlock><HeaderRow scope="subitem" columns={subColumns} template={subLayout.template} accent={row.group.color} /></SubitemBlock>;
      case "add-subitem":
        return <SubitemBlock><AddItemRow group={row.group} template={subLayout.template} parentId={row.parentId} /></SubitemBlock>;
      case "add-item":
        return <AddItemRow group={row.group} template={itemLayout.template} target={row.target} />;
      case "summary":
        return <SummaryRow group={row.group} items={row.items} columns={columns} template={itemLayout.template} />;
    }
  };

  if (api.board.groups.length === 0) {
    return (
      <EmptyState art={<BoardArt />} message="This board has no groups yet." hint="Groups hold the board's items, like weeks or stages.">
        <Button variant="outline" onClick={() => void api.createGroup("New group")}>New group</Button>
      </EmptyState>
    );
  }

  return (
    <DragDropProvider sensors={SENSORS} onDragStart={onDragStart} onDragMove={onDragMove} onDragEnd={onDragEnd}>
      <span id={hintId} className="sr-only">
        {reorder ? "Drag to move it, or use its menu to move it up, down or to another group." : "Drag to move it to another section."}
      </span>
      <RowDragContext value={rowDrag}>
        <div
          ref={scrollRef}
          role="grid"
          aria-label={api.board.name}
          aria-rowcount={rows.length}
          // Focus stays on the grid; this points screen readers at the active cell as the arrows move it.
          aria-activedescendant={cursor && !editing ? cellDomId(gridId, cursor.rowKey, cursor.col) : undefined}
          tabIndex={0}
          onKeyDown={onKeyDown}
          data-scrolled-x={scrolledX || undefined}
          onScroll={(e) => {
            setScrolledX(e.currentTarget.scrollLeft > 0);
            // The grid scrolls under a still pointer near its edge (dnd-kit's auto-scroll): the landing spot moves with it.
            if (dragRef.current) showDrop();
          }}
          // From md the grid starts 32px in. A margin, not padding, so the sticky name column stops at the inset while
          // the table scrolls sideways and nothing slides into the gutter.
          className="group/grid relative min-h-0 flex-1 overflow-auto outline-none md:ml-8"
        >
          {/* While rows are selected, room at the end so the bulk bar never covers the last rows. */}
          <div className="min-w-full" style={{ width: Math.max(itemLayout.width, subLayout.width + SUBITEM_INDENT), paddingBottom: selection.ids.size > 0 ? BULK_BAR_ROOM : undefined }}>
            <HeaderRow scope="item" columns={columns} template={itemLayout.template} sticky />
            {rows.length === 0 ? (
              <EmptyState message="No items match this view.">
                <Button size="sm" variant="outline" onClick={() => setView(EMPTY_VIEW)}>Clear view</Button>
              </EmptyState>
            ) : null}
            <div role="rowgroup" className="relative" style={{ height: virtualizer.getTotalSize() }}>
              {virtualizer.getVirtualItems().map((virtual) => (
                <div
                  key={virtual.key}
                  className="absolute left-0 top-0 w-full"
                  style={{ height: virtual.size, transform: `translateY(${virtual.start - HEADER_HEIGHT}px)` }}
                >
                  {renderRow(rows[virtual.index]!)}
                </div>
              ))}
              <DropBar control={barRef} />
            </div>
          </div>
        </div>
      </RowDragContext>
      {/* What follows the pointer: the handle's box, with the chip spilling out of it to the right. */}
      <DragOverlay dropAnimation={null}>{drag ? <DragChip label={drag.label} /> : null}</DragOverlay>
    </DragDropProvider>
  );
}

/** The 2px focus-colour bar where dragged rows will land. It holds its own state, so moving it re-renders nothing else. */
function DropBar({ control }: { control: RefObject<((y: number | null) => void) | null> }) {
  const [y, setY] = useState<number | null>(null);
  useImperativeHandle(control, () => setY, []);
  return y === null ? null : <div aria-hidden className="pointer-events-none absolute inset-x-0 z-[3] h-0.5 bg-cell-focus" style={{ top: y - 1 }} />;
}

/** The dragged row lifted under the pointer, like a dragged kanban card: its grip and name, or "3 items". */
function DragChip({ label }: { label: string }) {
  return (
    <div className="-my-2 flex h-10 w-72 items-center gap-2 rounded-sm border bg-card pr-3 text-sm font-medium shadow-md">
      <GripVerticalIcon className="size-4 shrink-0 text-muted-foreground" />
      <span className="truncate">{label}</span>
    </div>
  );
}

/**
 * A parent's subitems (their header, rows and add row) sit in an indented block: a gutter with a hairline down it, then
 * the subitem table. The sticky name cells inside stick after the gutter (--sticky-left), not at the grid's edge.
 */
function SubitemBlock({ children }: { children: ReactNode }) {
  return (
    <div className="flex h-full" style={{ "--sticky-left": `${SUBITEM_INDENT}px` } as CSSProperties}>
      <div aria-hidden className="sticky left-0 z-[2] h-full shrink-0 bg-background" style={{ width: SUBITEM_INDENT }}>
        <div className="ml-6 h-full w-px bg-grid-line" />
      </div>
      <div className="min-w-0 flex-1">{children}</div>
    </div>
  );
}
