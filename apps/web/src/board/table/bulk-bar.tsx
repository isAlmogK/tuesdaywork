"use client";

import { ArrowRightLeftIcon, CalendarIcon, CircleDotIcon, CopyIcon, SquareArrowRightIcon, Trash2Icon, UserIcon, XIcon, type LucideIcon } from "lucide-react";
import { useRef, useState, type ComponentProps } from "react";
import { Button } from "@/components/ui/button";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { isReadOnlyColumn } from "@/columns/meta";
import { uiFor } from "@/columns/registry";
import { solidColor } from "@/columns/shared/label-colors";
import { isPriorityLike } from "@/columns/shared/priority-like";
import type { Column } from "@/lib/types";
import { useBoardApi } from "../board-context";
import { useSelection } from "../selection-context";
import { useView } from "../view/view-context";
import { useMoveOptions, useRowCommands } from "./row-menu";

/**
 * The floating bar over the table while rows are selected: the count, Status, Owner and Date (each only when the board
 * has such a column, through that column's own editor), Move to (the sections the view shows, then Another board…),
 * Duplicate, Delete and Clear selection. Subitems use their own columns and have no Move to: they go with their parent.
 * Narrow, the buttons show their icon only, with the same names.
 */
export function BulkBar() {
  const { selection, clear } = useSelection();
  const count = selection.ids.size;
  return (
    <>
      {/* Always mounted, so screen readers hear the count as soon as it appears and as it changes. */}
      <span role="status" className="sr-only">{count > 0 ? `${count} selected` : ""}</span>
      {count > 0 ? <BulkBarBody ids={[...selection.ids]} count={count} onClear={clear} /> : null}
    </>
  );
}

function BulkBarBody({ ids, count, onClear }: { ids: string[]; count: number; onClear(): void }) {
  const api = useBoardApi();
  const commands = useRowCommands();
  const { hidden } = useView().view;
  const subitems = Boolean(api.itemsById[ids[0] ?? ""]?.parentId);
  // Not a column the view hides: a bulk edit must land where the person can see it.
  const columns = (subitems ? api.subitemColumns : api.itemColumns).filter((c) => !hidden.includes(c.id));
  const editable = (c: Column) => !isReadOnlyColumn(c) && uiFor(c.type)?.Editor !== undefined;
  const status = columns.find((c) => c.type === "status" && !isPriorityLike(c) && editable(c));
  const owner = columns.find((c) => c.type === "people" && editable(c));
  const date = columns.find((c) => c.type === "date" && editable(c));
  const moves = useMoveOptions();

  return (
    <div
      role="group"
      aria-label={subitems ? "Selected subitems" : "Selected items"}
      // w-max: an absolute box at left-1/2 would otherwise shrink to half the board and wrap its buttons.
      className="absolute bottom-4 left-1/2 z-20 flex w-max max-w-[calc(100%-2rem)] -translate-x-1/2 flex-wrap items-center justify-center gap-0.5 rounded-lg border bg-popover p-1 text-popover-foreground shadow-md animate-in fade-in-0 slide-in-from-bottom-4 duration-200"
    >
      <span className="px-2 text-sm font-medium whitespace-nowrap tabular-nums">{count} selected</span>
      <span aria-hidden className="mx-1 h-5 w-px bg-border" />
      {status ? <ColumnButton column={status} label="Status" icon={CircleDotIcon} ids={ids} /> : null}
      {owner ? <ColumnButton column={owner} label="Owner" icon={UserIcon} ids={ids} /> : null}
      {date ? <ColumnButton column={date} label="Date" icon={CalendarIcon} ids={ids} /> : null}
      {subitems ? null : (
        <DropdownMenu modal={false}>
          <DropdownMenuTrigger asChild>
            <BarButton label="Move to" icon={ArrowRightLeftIcon} />
          </DropdownMenuTrigger>
          <DropdownMenuContent align="center" side="top">
            {/* The sections on screen. One group: there is nowhere else on this board to go. */}
            {moves.length > 1 ? (
              <>
                {moves.map((m) => (
                  <DropdownMenuItem key={m.id} onSelect={() => commands.moveMany(ids, m)}>
                    <span aria-hidden className="size-3 shrink-0 rounded-sm" style={{ backgroundColor: solidColor(m.color) }} />
                    <span className="truncate">{m.name}</span>
                  </DropdownMenuItem>
                ))}
                <DropdownMenuSeparator />
              </>
            ) : null}
            <DropdownMenuItem onSelect={() => commands.askMoveToBoard(ids)}>
              <SquareArrowRightIcon />
              Another board…
            </DropdownMenuItem>
          </DropdownMenuContent>
        </DropdownMenu>
      )}
      <BarButton label="Duplicate" icon={CopyIcon} onClick={() => commands.duplicateMany(ids)} />
      <BarButton label="Delete" icon={Trash2Icon} destructive onClick={() => commands.askDeleteMany(ids)} />
      <span aria-hidden className="mx-1 h-5 w-px bg-border" />
      <Button size="icon" variant="ghost" aria-label="Clear selection" className="text-muted-foreground pointer-coarse:size-11" onClick={onClear}>
        <XIcon />
      </Button>
    </div>
  );
}

/** A ghost button whose label hides below 640px, leaving the icon and the same accessible name. */
function BarButton({ label, icon: Icon, destructive = false, ...props }: { label: string; icon: LucideIcon; destructive?: boolean } & ComponentProps<typeof Button>) {
  return (
    <Button
      variant="ghost"
      aria-label={label}
      className={destructive ? "text-destructive hover:bg-destructive/10 hover:text-destructive pointer-coarse:h-11" : "pointer-coarse:h-11"}
      {...props}
    >
      <Icon />
      <span className="hidden sm:inline">{label}</span>
    </Button>
  );
}

/** Status, Owner or Date: opens the column's own editor on the button, starting empty, and sets the pick on every row. */
function ColumnButton({ column, label, icon, ids }: { column: Column; label: string; icon: LucideIcon; ids: string[] }) {
  const api = useBoardApi();
  const commands = useRowCommands();
  const [open, setOpen] = useState(false);
  const button = useRef<HTMLButtonElement>(null);
  // A press on the button while the editor is open closes the editor (it counts as outside); the click must not reopen it.
  const pressedWhileOpen = useRef(false);
  const Editor = uiFor(column.type)?.Editor;
  const sample = api.itemsById[ids[0] ?? ""];
  if (!Editor || !sample) return null;
  return (
    // The editor anchors to this box (PopoverEditor fills its parent).
    <span className="relative inline-flex">
      <BarButton
        ref={button}
        label={label}
        icon={icon}
        aria-haspopup="dialog"
        aria-expanded={open}
        onPointerDown={() => { pressedWhileOpen.current = open; }}
        onClick={() => {
          if (pressedWhileOpen.current) {
            pressedWhileOpen.current = false;
            return;
          }
          setOpen(true);
        }}
      />
      {open ? (
        <Editor
          value={undefined}
          column={column}
          item={{ ...sample, values: {} }}
          ctx={api.cellContext}
          onCommit={(next) => {
            setOpen(false);
            commands.updateMany(ids, { [column.id]: next });
          }}
          onCancel={() => {
            setOpen(false);
            button.current?.focus();
          }}
        />
      ) : null}
    </span>
  );
}
