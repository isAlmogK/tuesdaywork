"use client";

import { ArrowDownIcon, ArrowLeftIcon, ArrowRightIcon, ArrowUpIcon, EyeOffIcon, FlagIcon, MoreHorizontalIcon, PlusIcon, Settings2Icon } from "lucide-react";
import { useRef, useState, type DragEvent } from "react";
import { InlineInput } from "@/components/inline-edit";
import {
  AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription,
  AlertDialogFooter, AlertDialogHeader, AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu, DropdownMenuContent, DropdownMenuGroup, DropdownMenuItem, DropdownMenuLabel, DropdownMenuSeparator, DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Input } from "@/components/ui/input";
import { COLUMN_META, COLUMN_TYPE_ORDER } from "@/columns/meta";
import { toggleId } from "@/columns/shared/labels";
import { columnIcon } from "@/forms/column-icons";
import type { ColumnType } from "@tuesday/core";
import type { Column } from "@/lib/types";
import { cn } from "@/lib/utils";
import { useBoardApi } from "../board-context";
import { ariaSort } from "../view/codec";
import type { SortRule } from "../view/types";
import { useView } from "../view/view-context";
import { COLUMN_HINTS, groupColumnTypes, searchColumnTypes } from "./column-groups";
import { ColumnSettingsDialog } from "./column-settings/column-settings-dialog";
import { GroupBar } from "./group-bar";
import { STICKY_EDGE } from "./layout";
import { dropSide, neighbourAnchor, reorderPosition, type DropAnchor } from "./reorder";
import { ResizeHandle } from "./resize-handle";
import { uniqueTitle } from "./unique-title";

function SortMark({ columnId, sorts }: { columnId: string; sorts: SortRule[] }) {
  const rule = sorts.find((s) => s.columnId === columnId);
  if (!rule) return null;
  return rule.dir === "asc" ? <ArrowUpIcon className="size-3 shrink-0" /> : <ArrowDownIcon className="size-3 shrink-0" />;
}

/** The header menu sorts by one column; the toolbar's Sort menu builds sorts on several columns. */
function SortItems({ columnId }: { columnId: string }) {
  const { view, setView } = useView();
  return (
    <>
      <DropdownMenuItem onSelect={() => setView({ sorts: [{ columnId, dir: "asc" }] })}><ArrowUpIcon /> Sort ascending</DropdownMenuItem>
      <DropdownMenuItem onSelect={() => setView({ sorts: [{ columnId, dir: "desc" }] })}><ArrowDownIcon /> Sort descending</DropdownMenuItem>
      {view.sorts.length ? <DropdownMenuItem onSelect={() => setView({ sorts: [] })}>Clear sort</DropdownMenuItem> : null}
    </>
  );
}

function MenuButton({ label, className = "ml-auto" }: { label: string; className?: string }) {
  return (
    <DropdownMenuTrigger asChild>
      <Button size="icon-xs" variant="ghost" aria-label={label} className={cn("shrink-0 opacity-0 group-hover/header:opacity-100 focus-visible:opacity-100 data-[state=open]:opacity-100", className)}>
        <MoreHorizontalIcon />
      </Button>
    </DropdownMenuTrigger>
  );
}

export function NameHeaderCell({ scope, indent, accent }: { scope: "item" | "subitem"; indent: number; accent?: string }) {
  const { view } = useView();
  return (
    <div
      role="columnheader"
      aria-sort={scope === "item" ? ariaSort(view.sorts, "name") : undefined}
      className={cn("group/header sticky left-[var(--sticky-left,0px)] z-[1] flex items-center gap-1 bg-header-bg pr-1", STICKY_EDGE)}
      style={{ paddingLeft: indent }}
    >
      {accent ? <GroupBar color={accent} /> : null}
      <span>{scope === "item" ? "Item" : "Subitem"}</span>
      {scope === "item" ? (
        <>
          <SortMark columnId="name" sorts={view.sorts} />
          <DropdownMenu modal={false}>
            <MenuButton label="Item column menu" />
            <DropdownMenuContent align="start"><SortItems columnId="name" /></DropdownMenuContent>
          </DropdownMenu>
        </>
      ) : null}
    </div>
  );
}

// The header being dragged. Drag events can't read their data until the drop, so the drop targets read this instead.
let dragging: string | null = null;
const dragType = (scope: string) => `application/x-tuesday-column-${scope}`;

/** visibleIds: the scope's visible columns in display order, for Move left and Move right. */
export function ColumnHeaderCell({ column, visibleIds }: { column: Column; visibleIds: string[] }) {
  const api = useBoardApi();
  const { view, setView } = useView();
  const [renaming, setRenaming] = useState(false);
  const [dropAt, setDropAt] = useState<DropAnchor["side"] | null>(null);
  const [isSource, setIsSource] = useState(false);
  // A drag that starts on the resize handle resizes; it must not also pick the column up.
  const fromHandle = useRef(false);
  const left = neighbourAnchor(visibleIds, column.id, -1);
  const right = neighbourAnchor(visibleIds, column.id, 1);

  // Where a drop over this header would land, or null when it wouldn't change the order.
  function landing(event: DragEvent<HTMLDivElement>): DropAnchor | null {
    if (!dragging || !event.dataTransfer.types.includes(dragType(column.scope))) return null;
    const anchor = { id: column.id, side: dropSide(event.clientX, event.currentTarget.getBoundingClientRect()) };
    const scoped = (column.scope === "item" ? api.itemColumns : api.subitemColumns);
    return reorderPosition(scoped, dragging, anchor) ? anchor : null;
  }
  const [confirming, setConfirming] = useState(false);
  const [converting, setConverting] = useState(false);
  const [settingsOpen, setSettingsOpen] = useState(false);
  // Keep the menu from pulling focus back to its button, which would close the rename input at once.
  const skipFocus = useRef(false);
  const sortable = column.scope === "item"; // sorting applies to top-level items

  return (
    <div
      role="columnheader"
      aria-sort={sortable ? ariaSort(view.sorts, column.id) : undefined}
      data-dragging={isSource || undefined}
      className="group/header relative flex min-w-0 cursor-grab items-center justify-center gap-1 border-l border-grid-line px-7 data-[dragging]:opacity-50"
      draggable={!renaming}
      onPointerDownCapture={(e) => {
        fromHandle.current = (e.target as HTMLElement).closest('[role="separator"]') !== null;
      }}
      onDragStart={(e) => {
        if (fromHandle.current) return void e.preventDefault();
        dragging = column.id;
        setIsSource(true);
        e.dataTransfer.effectAllowed = "move";
        e.dataTransfer.setData(dragType(column.scope), column.id);
      }}
      onDragEnd={() => {
        dragging = null;
        setIsSource(false);
      }}
      onDragOver={(e) => {
        const anchor = landing(e);
        setDropAt(anchor?.side ?? null);
        if (!anchor) return;
        e.preventDefault(); // allows the drop
        e.dataTransfer.dropEffect = "move";
      }}
      onDragLeave={(e) => {
        if (!e.currentTarget.contains(e.relatedTarget as Node | null)) setDropAt(null);
      }}
      onDrop={(e) => {
        const anchor = landing(e);
        const id = dragging;
        setDropAt(null);
        if (!anchor || !id) return;
        e.preventDefault();
        void api.moveColumn(id, anchor);
      }}
    >
      {dropAt ? (
        // Where the column will land: a 2px bar on this header's left or right edge.
        <span aria-hidden className={cn("pointer-events-none absolute inset-y-0 z-[3] w-0.5 bg-cell-focus", dropAt === "before" ? "-left-px" : "-right-px")} />
      ) : null}
      {renaming ? (
        <InlineInput
          defaultValue={column.title}
          ariaLabel="Column title"
          onSubmit={(title) => {
            setRenaming(false);
            void api.updateColumn(column.id, { title });
          }}
          onCancel={() => setRenaming(false)}
        />
      ) : (
        <span className="truncate" title={column.title} onDoubleClick={() => setRenaming(true)}>{column.title}</span>
      )}
      {sortable ? <SortMark columnId={column.id} sorts={view.sorts} /> : null}
      <DropdownMenu modal={false}>
        <MenuButton label={`${column.title} column menu`} className="absolute right-2 top-1/2 -translate-y-1/2" />
        <DropdownMenuContent
          align="end"
          onCloseAutoFocus={(e) => {
            if (skipFocus.current) {
              e.preventDefault();
              skipFocus.current = false;
            }
          }}
        >
          <DropdownMenuItem onSelect={() => { skipFocus.current = true; setRenaming(true); }}>Rename</DropdownMenuItem>
          <DropdownMenuItem onSelect={() => setSettingsOpen(true)}><Settings2Icon /> Settings</DropdownMenuItem>
          {/* The same change as the toolbar's Hide menu, so its count goes up by one. */}
          <DropdownMenuItem onSelect={() => setView({ hidden: toggleId(view.hidden, column.id) })}><EyeOffIcon /> Hide column</DropdownMenuItem>
          {column.type === "status" ? (
            <DropdownMenuItem onSelect={() => setConverting(true)}><FlagIcon /> Convert to Priority</DropdownMenuItem>
          ) : null}
          <DropdownMenuItem disabled={!left} onSelect={() => left && void api.moveColumn(column.id, left)}><ArrowLeftIcon /> Move left</DropdownMenuItem>
          <DropdownMenuItem disabled={!right} onSelect={() => right && void api.moveColumn(column.id, right)}><ArrowRightIcon /> Move right</DropdownMenuItem>
          {sortable ? <SortItems columnId={column.id} /> : null}
          <DropdownMenuSeparator />
          <DropdownMenuItem variant="destructive" onSelect={() => setConfirming(true)}>Delete column</DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>
      <AlertDialog open={confirming} onOpenChange={setConfirming}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Delete the “{column.title}” column?</AlertDialogTitle>
            <AlertDialogDescription>The column and its values disappear from every item on this board. This can't be undone.</AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancel</AlertDialogCancel>
            <AlertDialogAction variant="destructive" onClick={() => void api.deleteColumn(column.id)}>Delete column</AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
      {/* Boards copied from monday keep Priority as a Status column; this makes it a real Priority (My Work reads it). */}
      <AlertDialog open={converting} onOpenChange={setConverting}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Convert “{column.title}” to Priority?</AlertDialogTitle>
            <AlertDialogDescription>
              Its labels and values stay. It stops counting as this board&apos;s Status, so Done and On hold no longer come from it.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancel</AlertDialogCancel>
            <AlertDialogAction onClick={() => void api.convertToPriority(column.id)}>Convert</AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
      <ColumnSettingsDialog column={column} open={settingsOpen} onOpenChange={setSettingsOpen} />
      <ResizeHandle column={column} />
    </div>
  );
}

export function AddColumnCell({ scope }: { scope: "item" | "subitem" }) {
  const api = useBoardApi();
  const titles = (scope === "item" ? api.itemColumns : api.subitemColumns).map((c) => c.title);
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const label = (type: ColumnType) => COLUMN_META[type].label;
  // A goal is one item's target, so subitems can't have a Goal column (core refuses it too).
  const types = scope === "item" ? COLUMN_TYPE_ORDER : COLUMN_TYPE_ORDER.filter((t) => t !== "goal");
  const groups = groupColumnTypes(searchColumnTypes(types, query, label));
  const add = (type: ColumnType) => void api.createColumn({ scope, type, title: uniqueTitle(titles, COLUMN_META[type].label) });
  return (
    <div role="columnheader" className="flex items-center justify-center border-l border-grid-line">
      <DropdownMenu
        modal={false}
        open={open}
        onOpenChange={(next) => {
          setOpen(next);
          if (!next) setQuery("");
        }}
      >
        <DropdownMenuTrigger asChild>
          <Button size="icon-xs" variant="ghost" aria-label={scope === "item" ? "Add column" : "Add subitem column"}>
            <PlusIcon />
          </Button>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end" className="max-h-96 overflow-y-auto">
          <div className="p-1">
            <Input
              autoFocus
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Search column types"
              aria-label="Search column types"
              className="h-8"
              onKeyDown={(e) => {
                // Typing stays in the field (the menu would jump to an item by its first letter). Escape and Tab work as
                // in any menu, Down moves into the list and Enter adds the first match.
                if (e.key === "Escape" || e.key === "Tab") return;
                e.stopPropagation();
                if (e.key === "ArrowDown") {
                  e.preventDefault();
                  e.currentTarget.closest("[role=menu]")?.querySelector<HTMLElement>("[role=menuitem]")?.focus();
                } else if (e.key === "Enter") {
                  e.preventDefault();
                  const first = groups[0]?.types[0];
                  if (!first) return;
                  add(first);
                  setOpen(false);
                  setQuery("");
                }
              }}
            />
          </div>
          {groups.map((g) => (
            <DropdownMenuGroup key={g.title}>
              <DropdownMenuLabel>{g.title}</DropdownMenuLabel>
              {g.types.map((type) => {
                const Icon = columnIcon(type);
                const hint = COLUMN_HINTS[type];
                return (
                  <DropdownMenuItem key={type} textValue={label(type)} aria-description={hint} onSelect={() => add(type)}>
                    <Icon />
                    {label(type)}
                    {hint ? <span aria-hidden className="text-xs text-muted-foreground">{hint}</span> : null}
                  </DropdownMenuItem>
                );
              })}
            </DropdownMenuGroup>
          ))}
          {groups.length === 0 ? <p className="px-1.5 py-1 text-xs text-muted-foreground">No column type matches.</p> : null}
        </DropdownMenuContent>
      </DropdownMenu>
    </div>
  );
}
