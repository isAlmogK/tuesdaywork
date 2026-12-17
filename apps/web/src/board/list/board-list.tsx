"use client";

import { useVirtualizer } from "@tanstack/react-virtual";
import { ChevronDownIcon, ChevronRightIcon, ListTreeIcon, MessageCircleIcon } from "lucide-react";
import { useMemo, useRef } from "react";
import { PeopleAvatars } from "@/columns/people/avatars";
import { uiFor } from "@/columns/registry";
import { accentColor } from "@/columns/shared/label-colors";
import { BoardArt } from "@/components/empty-art";
import { EmptyState } from "@/components/empty-state";
import { Button } from "@/components/ui/button";
import type { Column, Group, Item } from "@/lib/types";
import { useBoardApi } from "../board-context";
import { isTempId } from "../items-store";
import { newItemTarget, type NewItemTarget } from "../new-item";
import { InlineAdd } from "../inline-add";
import { isEmptyValue } from "../panel/fold-fields";
import { buildRows, type Row } from "../rows";
import { GroupBar } from "../table/group-bar";
import { commentLabel } from "../table/comment-label";
import { openItem } from "../url-actions";
import { useCollapsedGroups } from "../use-collapsed-groups";
import type { Section } from "../view/group-by";
import { EMPTY_VIEW } from "../view/types";
import { useView } from "../view/view-context";
import { listFields } from "./list-fields";

/** The rows a phone's list shows: the table's, without subitems or summaries. */
type ListRow = Extract<Row, { kind: "group" | "item" | "add-item" }>;

const LIST_HEIGHT: Record<ListRow["kind"], number> = { group: 48, item: 64, "add-item": 44 };

const NO_EXPANDED: ReadonlySet<string> = new Set();

/**
 * The Table view on a phone (below 768px): the same sections the table takes (search, Person, Filter, Sort and Group
 * by apply), as a virtualised list. A group header folds its group (the table's collapse state), each item is a
 * two-line button that opens its panel, and each group ends with its add row. Nothing here selects, drags or edits a
 * cell: editing happens in the item panel. `columns` are the view's visible item columns.
 */
export function BoardList({ sections, subitems, columns }: {
  sections: Section[]; subitems: ReadonlyMap<string, Item[]>; columns: Column[];
}) {
  const api = useBoardApi();
  const { setView, groupBy } = useView();
  const { collapsed, toggle } = useCollapsedGroups();
  const scrollRef = useRef<HTMLDivElement>(null);
  const fields = useMemo(() => listFields(columns), [columns]);

  // The table's rows (an empty section from a column is left out there too), less subitems and summary rows.
  const rows = useMemo(
    () => buildRows({
      sections: sections.filter((s) => !s.virtual || s.items.length > 0), subitems, collapsed, expanded: NO_EXPANDED,
      addTarget: (section) => newItemTarget(groupBy, section, { groups: api.board.groups, columns: api.itemColumns }),
    }).filter((r): r is ListRow => r.kind === "group" || r.kind === "item" || r.kind === "add-item"),
    [sections, subitems, collapsed, groupBy, api.board.groups, api.itemColumns],
  );

  const virtualizer = useVirtualizer({
    count: rows.length,
    getScrollElement: () => scrollRef.current,
    estimateSize: (index) => LIST_HEIGHT[rows[index]!.kind],
    getItemKey: (index) => rows[index]!.key,
    overscan: 12,
  });

  if (api.board.groups.length === 0) {
    return (
      <EmptyState art={<BoardArt />} message="This board has no groups yet." hint="Groups hold the board's items, like weeks or stages.">
        <Button variant="outline" onClick={() => void api.createGroup("New group")}>New group</Button>
      </EmptyState>
    );
  }

  if (rows.length === 0) {
    return (
      <EmptyState message="No items match this view.">
        <Button size="sm" variant="outline" onClick={() => setView(EMPTY_VIEW)}>Clear view</Button>
      </EmptyState>
    );
  }

  const renderRow = (row: ListRow) => {
    switch (row.kind) {
      case "group":
        return <ListGroupHeader group={row.group} count={row.count} collapsed={row.collapsed} onToggle={() => toggle(row.group.id)} />;
      case "item":
        return <ListItemRow item={row.item} group={row.group} subitemCount={row.subitemCount} fields={fields} />;
      case "add-item":
        return <ListAddRow group={row.group} target={row.target} />;
    }
  };

  return (
    <div ref={scrollRef} className="min-h-0 flex-1 overflow-y-auto overflow-x-hidden px-4">
      <div role="list" aria-label={api.board.name} className="relative" style={{ height: virtualizer.getTotalSize() }}>
        {virtualizer.getVirtualItems().map((virtual) => (
          <div
            key={virtual.key}
            role="listitem"
            className="absolute left-0 top-0 w-full"
            style={{ height: virtual.size, transform: `translateY(${virtual.start}px)` }}
          >
            {renderRow(rows[virtual.index]!)}
          </div>
        ))}
      </div>
    </div>
  );
}

/** The collapse chevron, the name in the group's colour and the count. Not editable here; a column's sections look the same. */
function ListGroupHeader({ group, count, collapsed, onToggle }: { group: Group; count: number; collapsed: boolean; onToggle(): void }) {
  const color = accentColor(group.color);
  return (
    <h2 className="flex h-full items-end">
      <button
        type="button"
        aria-expanded={!collapsed}
        className="flex h-11 w-full min-w-0 items-center gap-1.5 rounded-sm text-left outline-none focus-visible:ring-2 focus-visible:ring-ring"
        onClick={onToggle}
      >
        <span className="flex size-6 shrink-0 items-center justify-center" style={{ color }}>
          {collapsed ? <ChevronRightIcon className="size-4" aria-hidden /> : <ChevronDownIcon className="size-4" aria-hidden />}
        </span>
        <span className="min-w-0 truncate text-sm font-semibold" style={{ color }}>{group.name}</span>
        <span className="shrink-0 text-xs tabular-nums text-muted-foreground">{count} {count === 1 ? "item" : "items"}</span>
      </button>
    </h2>
  );
}

/**
 * Line one is the name; line two the status as a solid pill, the date (red when overdue), up to three avatars, and at
 * the right the subitem and update counts. A field the item has no value for takes no space.
 */
function ListItemRow({ item, group, subitemCount, fields }: {
  item: Item; group: Group; subitemCount: number; fields: ReturnType<typeof listFields>;
}) {
  const api = useBoardApi();
  const ctx = api.cellContext;
  const temp = isTempId(item.id);
  const valued = (column: Column | undefined): column is Column => column !== undefined && !isEmptyValue(item.values[column.id]);
  const cell = (column: Column) => {
    const ui = uiFor(column.type);
    return ui ? <ui.Cell value={item.values[column.id]} column={column} item={item} ctx={ctx} /> : null;
  };
  const people = valued(fields.people) ? (item.values[fields.people.id] as string[]) : [];
  return (
    <button
      type="button"
      disabled={temp}
      // group/row: the avatars' rings follow the row's hover fill.
      className="group/row relative flex h-full w-full min-w-0 flex-col justify-center gap-1 overflow-hidden border-b border-grid-line pr-1 pl-3 text-left outline-none hover:bg-row-hover focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-cell-focus disabled:opacity-60"
      onClick={() => openItem(item.id)}
    >
      <GroupBar color={group.color} />
      <span className="w-full truncate text-sm">{item.name}</span>
      <span className="flex h-6 w-full min-w-0 items-center gap-2 text-xs text-muted-foreground">
        {valued(fields.status) ? (
          // The status column's own cell, as a pill (its label in text-xs, like the palette's).
          <span className="flex h-6 w-fit min-w-12 max-w-40 shrink overflow-hidden rounded-sm [&>div]:text-xs">{cell(fields.status)}</span>
        ) : null}
        {valued(fields.date) ? (
          // The date column's own cell (an overdue date is red), without the table cell's side padding.
          <span className={fields.date.type === "timeline" ? "flex h-6 w-32 shrink-0 [&>div]:px-0" : "flex h-6 shrink-0 [&>div]:px-0 [&>div>span]:text-xs"}>
            {cell(fields.date)}
          </span>
        ) : null}
        {people.length > 0 ? <span className="flex shrink-0"><PeopleAvatars ids={people} members={api.members} max={3} /></span> : null}
        {subitemCount > 0 || item.commentCount > 0 ? (
          <span className="ml-auto flex shrink-0 items-center gap-3 pl-1 tabular-nums">
            {subitemCount > 0 ? (
              <span className="flex items-center gap-1">
                <ListTreeIcon className="size-4" aria-hidden />
                <span aria-hidden>{subitemCount}</span>
                <span className="sr-only">{subitemCount === 1 ? "1 subitem" : `${subitemCount} subitems`}</span>
              </span>
            ) : null}
            {item.commentCount > 0 ? (
              <span className="flex items-center gap-1">
                <MessageCircleIcon className="size-4" aria-hidden />
                <span aria-hidden>{item.commentCount}</span>
                <span className="sr-only">{commentLabel(item.commentCount)}</span>
              </span>
            ) : null}
          </span>
        ) : null}
      </span>
    </button>
  );
}

/** "+ Add item" at the end of a group (the table's target rule), with the group's bar and a hairline under it. */
function ListAddRow({ group, target }: { group: Group; target: NewItemTarget }) {
  const api = useBoardApi();
  return (
    <div className="relative flex h-full items-center border-b border-grid-line pl-3 focus-within:ring-2 focus-within:ring-inset focus-within:ring-cell-focus">
      <GroupBar color={group.color} />
      <InlineAdd
        label={`Add item to ${group.name}`}
        placeholder="+ Add item"
        onAdd={(name) => void api.createItem({ name, ...target })}
      />
    </div>
  );
}
