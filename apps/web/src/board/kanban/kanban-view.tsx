"use client";

import { DragDropProvider, useDraggable, useDroppable } from "@dnd-kit/react";
import { useMemo, useRef, useState } from "react";
import { BoardArt } from "@/components/empty-art";
import { EmptyState } from "@/components/empty-state";
import { Button } from "@/components/ui/button";
import { formatDateValue, type DateValue } from "@/columns/date/value";
import { PeopleAvatars } from "@/columns/people/avatars";
import { solidLabelStyle } from "@/columns/shared/label-colors";
import type { Column, Item } from "@/lib/types";
import { cn } from "@/lib/utils";
import { useBoardApi } from "../board-context";
import { InlineAdd } from "../inline-add";
import { newItemTarget, type NewItemTarget } from "../new-item";
import { openItem } from "../url-actions";
import { canMoveItems, moveTarget, type Section } from "../view/group-by";
import { EMPTY_VIEW } from "../view/types";
import { useView } from "../view/view-context";
import { cardFields } from "./card-fields";

// Lanes render this many cards at a time, so a 5,000-item board stays fast without virtualizing lanes.
const LANE_PAGE = 100;

/** columns: the board's visible item columns. Cards show the first People and Date column among them. */
export function KanbanView({ sections, columns }: { sections: Section[]; columns: Column[] }) {
  const api = useBoardApi();
  const { groupBy, setView } = useView();
  // Cards move only between board groups or the labels of a status-like column (the spec's moving rule).
  const movable = canMoveItems(groupBy, api.itemColumns);
  const byId = useMemo(() => new Map(sections.map((s) => [s.group.id, s])), [sections]);
  const { people, date } = cardFields(columns);
  const targetOf = (section: Section) => newItemTarget(groupBy, section, { groups: api.board.groups, columns: api.itemColumns });
  // An empty board still shows its lanes when they take new items, so the first one can be typed into a lane.
  const addable = sections.some((s) => targetOf(s) !== null);

  if (sections.every((s) => s.items.length === 0) && !(api.items.length === 0 && addable)) {
    if (api.items.length > 0) {
      return (
        <EmptyState message="No items match this view.">
          <Button size="sm" variant="outline" onClick={() => setView(EMPTY_VIEW)}>Clear view</Button>
        </EmptyState>
      );
    }
    // The toolbar's New item, just above, is the one action; a second button here would repeat it. Without groups
    // New item is off, so the table's "New group" is offered instead.
    if (api.board.groups.length === 0) {
      return (
        <EmptyState art={<BoardArt />} message="This board has no groups yet." hint="Groups hold the board's items, like weeks or stages.">
          <Button variant="outline" onClick={() => void api.createGroup("New group")}>New group</Button>
        </EmptyState>
      );
    }
    // The action is the toolbar's New item, right above: the one primary button stays the only one.
    return <EmptyState art={<BoardArt />} message="No items yet." hint="Add one with New item." />;
  }

  return (
    <DragDropProvider
      onDragEnd={(event) => {
        if (event.canceled) return;
        const source = event.operation.source;
        const target = event.operation.target;
        if (!source || !target) return;
        const item = api.itemsById[String(source.id)];
        const section = byId.get(String(target.id));
        const move = section ? moveTarget(groupBy, section, api.itemColumns) : null;
        if (!item || !move) return;
        if (move.kind === "group") {
          if (item.groupId !== move.groupId) api.moveItem(item.id, move.groupId);
        } else if ((item.values[move.columnId] ?? null) !== move.value) {
          api.updateItem(item.id, { values: { [move.columnId]: move.value } });
        }
      }}
    >
      <div className="flex min-h-0 flex-1 gap-3 overflow-x-auto p-4 md:px-8">
        {sections.map((section) => (
          <KanbanLane key={section.group.id} section={section} target={targetOf(section)} movable={movable} people={people} date={date} />
        ))}
      </div>
    </DragDropProvider>
  );
}

/** A lane headed by a solid bar in its colour, with the name and count, like monday's kanban. */
function KanbanLane({ section, target, movable, people, date }: { section: Section; target: NewItemTarget | null; movable: boolean; people?: Column; date?: Column }) {
  const api = useBoardApi();
  const { group, items } = section;
  const { ref, isDropTarget } = useDroppable({ id: group.id, disabled: !movable });
  const [limit, setLimit] = useState(LANE_PAGE);
  return (
    <section
      ref={ref}
      aria-label={group.name}
      data-drop-target={isDropTarget || undefined}
      className="flex w-72 shrink-0 flex-col overflow-hidden rounded-md bg-muted/60 data-[drop-target]:ring-2 data-[drop-target]:ring-cell-focus"
    >
      <header className="flex h-9 shrink-0 items-center gap-2 px-3" style={solidLabelStyle(group.color)}>
        <span className="truncate text-sm font-semibold">{group.name}</span>
        <span className="ml-auto text-xs font-medium tabular-nums">{items.length}</span>
      </header>
      <div className="flex min-h-16 flex-col gap-2 overflow-y-auto p-2">
        {items.slice(0, limit).map((item) => <KanbanCard key={item.id} item={item} movable={movable} people={people} date={date} />)}
        {items.length > limit ? (
          <Button variant="ghost" size="sm" onClick={() => setLimit(limit + LANE_PAGE)}>
            Show {Math.min(LANE_PAGE, items.length - limit)} more
          </Button>
        ) : null}
        {target ? (
          // The lane's last line, under its cards: no box until hover or focus, like the table's add row.
          <div className="flex h-9 shrink-0 items-center rounded-sm px-3 hover:bg-card focus-within:bg-card focus-within:ring-2 focus-within:ring-cell-focus">
            <InlineAdd label={`Add item to ${group.name}`} placeholder="+ Add item" onAdd={(name) => void api.createItem({ name, ...target })} />
          </div>
        ) : null}
      </div>
    </section>
  );
}

/** White, hairline border, 4px radius; a shadow only while it's picked up. */
function KanbanCard({ item, movable, people, date }: { item: Item; movable: boolean; people?: Column; date?: Column }) {
  const api = useBoardApi();
  const { ref, isDragging } = useDraggable({ id: item.id, disabled: !movable });
  // A drag ends with a click on the card; only a click without movement opens the item.
  const pressedAt = useRef<{ x: number; y: number } | null>(null);
  const owners = people ? (item.values[people.id] as string[] | undefined) : undefined;
  const due = date ? (item.values[date.id] as DateValue | undefined) : undefined;
  return (
    <article
      ref={ref}
      aria-label={item.name}
      data-dragging={isDragging || undefined}
      className={cn("rounded-sm border bg-card p-3 text-sm transition-shadow duration-150 data-[dragging]:shadow-md", movable ? "cursor-grab" : "cursor-pointer")}
      onPointerDown={(e) => {
        pressedAt.current = { x: e.clientX, y: e.clientY };
      }}
      onClick={(e) => {
        const start = pressedAt.current;
        if (start && Math.hypot(e.clientX - start.x, e.clientY - start.y) > 4) return;
        openItem(item.id);
      }}
    >
      <p className="line-clamp-3 font-medium">{item.name}</p>
      {owners?.length || due ? (
        <div className="mt-2 flex items-center justify-between gap-2 text-xs text-muted-foreground">
          {owners?.length ? <PeopleAvatars ids={owners} members={api.members} /> : <span />}
          {due ? <span className="tabular-nums">{formatDateValue(due)}</span> : null}
        </div>
      ) : null}
    </article>
  );
}
