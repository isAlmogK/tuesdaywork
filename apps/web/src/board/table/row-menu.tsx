"use client";

import { MoreHorizontalIcon } from "lucide-react";
import { useRouter } from "next/navigation";
import { createContext, use, useCallback, useMemo, useRef, useState, type ComponentType, type MouseEvent, type ReactNode } from "react";
import { toast } from "sonner";
import { copyLink } from "@/components/menu-actions";
import { MoveToBoardDialog } from "@/components/move-to-board-dialog";
import {
  AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription,
  AlertDialogFooter, AlertDialogHeader, AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { Button } from "@/components/ui/button";
import {
  ContextMenu, ContextMenuCheckboxItem, ContextMenuContent, ContextMenuItem, ContextMenuSeparator, ContextMenuSub,
  ContextMenuSubContent, ContextMenuSubTrigger, ContextMenuTrigger,
} from "@/components/ui/context-menu";
import {
  DropdownMenu, DropdownMenuCheckboxItem, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuSub,
  DropdownMenuSubContent, DropdownMenuSubTrigger, DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { solidColor } from "@/columns/shared/label-colors";
import type { Item } from "@/lib/types";
import { cn } from "@/lib/utils";
import type { BoardOption } from "@/my-work/board-picker";
import { teamBoards } from "@/server/team-boards";
import { useBoardApi } from "../board-context";
import { MOVE_BOARD_LIMIT, moveTitle, movedMessage } from "../move-to-board";
import { useDeleteItem } from "../panel/delete-item-button";
import { useSelection } from "../selection-context";
import { closeItem } from "../url-actions";
import { isAtTarget, lowerFirst, moveOptions, type MoveOption } from "../view/group-by";
import { useView } from "../view/view-context";
import { rowActions, type RowAction } from "./row-actions";
import { RowDragContext } from "./row-drag";
import { itemsLabel } from "./selection";

/** items.bulkUpdate, bulkMove and bulkDelete take at most this many items. */
const BULK_LIMIT = 500;
/** Duplicate makes one item per call, so it stops at this many. */
const DUPLICATE_LIMIT = 50;
/** Moving more than this many asks first (the MCP's bulk rule). */
const CONFIRM_MOVE_OVER = 20;

/** What the row menus and the bulk bar do to several rows. Each clears the selection once it succeeds. */
export interface RowCommands {
  /** The one-item delete confirm (then the Undo toast). */
  askDelete(item: Item): void;
  /** "Delete 3 items?", then the Undo toast. */
  askDeleteMany(ids: string[]): void;
  /** Moves to a section (a board group, or a label of the column the view groups by) at once, or asks first above 20 items. */
  moveMany(ids: string[], to: MoveOption): void;
  /** Opens Move to another board for these items (top-level ones: subitems go with their parent). */
  askMoveToBoard(ids: string[]): void;
  duplicateMany(ids: string[]): void;
  updateMany(ids: string[], values: Record<string, unknown>): void;
}

function tooMany(ids: string[]): boolean {
  if (ids.length <= BULK_LIMIT) return false;
  toast.error(`Change up to ${BULK_LIMIT} items at a time.`);
  return true;
}

const RowCommandsContext = createContext<RowCommands | null>(null);

export function useRowCommands(): RowCommands {
  const commands = use(RowCommandsContext);
  if (!commands) throw new Error("useRowCommands must be used inside RowCommandsProvider");
  return commands;
}

/** The sections on screen that rows can move to, for the row menus and the bulk bar. */
export function useMoveOptions(): MoveOption[] {
  const { board, itemColumns } = useBoardApi();
  const { groupBy } = useView();
  return useMemo(() => moveOptions(groupBy, board, itemColumns), [groupBy, board, itemColumns]);
}

/**
 * Holds the row menus' and the bulk bar's commands and their confirm dialogs, rendered once per board (not per row).
 * Mount it inside SelectionProvider.
 */
export function RowCommandsProvider({ children }: { children: ReactNode }) {
  const api = useBoardApi();
  const apiRef = useRef(api);
  apiRef.current = api;
  const { clear } = useSelection();
  const deleteItem = useDeleteItem();
  const [deleting, setDeleting] = useState<string[] | null>(null);
  const [moving, setMoving] = useState<{ ids: string[]; to: MoveOption } | null>(null);
  // The dialogs keep their last words while they close.
  const [deleteWords, setDeleteWords] = useState({ label: "", detail: "" });
  const [moveWords, setMoveWords] = useState({ count: 0, to: "", detail: "" });
  const busy = useRef(false);
  const router = useRouter();
  // Move to another board: the items asked for, and the team's other boards (asked for on each open).
  const [boarding, setBoarding] = useState<string[] | null>(null);
  const [boardTitle, setBoardTitle] = useState("");
  const [otherBoards, setOtherBoards] = useState<BoardOption[] | null>(null);
  const { bulkDelete, bulkMove, bulkUpdate, duplicateItem, moveToBoard } = api;
  const { ask } = deleteItem;

  // The board's order (group, then position), so moved and duplicated items keep the order they had.
  const inBoardOrder = useCallback((ids: string[]) => {
    const { board, itemsById } = apiRef.current;
    const groupIndex = new Map([...board.groups].sort((a, b) => a.position - b.position).map((g, i) => [g.id, i]));
    const key = (id: string) => {
      const item = itemsById[id];
      return item ? [groupIndex.get(item.groupId) ?? 0, item.position] : [Infinity, 0];
    };
    return [...ids].sort((a, b) => {
      const [ga, pa] = key(a);
      const [gb, pb] = key(b);
      return ga! - gb! || pa! - pb!;
    });
  }, []);

  const runMove = useCallback(async (ids: string[], { target }: MoveOption) => {
    if (target.kind === "group") {
      if (await bulkMove(ids, target.groupId)) clear();
      return;
    }
    // Grouped by a status-like column, moving sets that column, as dragging a row to the section does.
    const { itemsById, itemColumns } = apiRef.current;
    const changed = ids.filter((id) => itemsById[id] && !isAtTarget(itemsById[id], target, itemColumns));
    if (changed.length === 0 || (await bulkUpdate(changed, { [target.columnId]: target.value }))) clear();
  }, [bulkMove, bulkUpdate, clear]);

  const runDelete = useCallback(async (ids: string[]) => {
    const open = new URLSearchParams(window.location.search).get("item");
    if (open && ids.includes(open)) closeItem();
    if (await bulkDelete(ids)) clear();
  }, [bulkDelete, clear]);

  const askMoveToBoard = useCallback((ids: string[]) => {
    const { board, itemsById } = apiRef.current;
    const top = inBoardOrder(ids.filter((id) => itemsById[id] && !itemsById[id].parentId));
    if (top.length === 0) return;
    if (top.length > MOVE_BOARD_LIMIT) return void toast(`Move up to ${MOVE_BOARD_LIMIT} items to another board at a time.`);
    setBoarding(top);
    setBoardTitle(moveTitle(top.map((id) => itemsById[id]!.name)));
    setOtherBoards(null);
    void teamBoards().then((res) => {
      if (res.ok) return setOtherBoards(res.data.filter((b) => b.id !== board.id));
      setBoarding(null);
      toast.error(res.message);
    });
  }, [inBoardOrder]);

  // The dialog closes and the rows leave at once; a refusal brings back the ones that didn't move (useBoard toasts why).
  const runMoveToBoard = useCallback(async (ids: string[], board: BoardOption, groupId: string | undefined) => {
    setBoarding(null);
    const open = new URLSearchParams(window.location.search).get("item");
    if (open && ids.includes(open)) closeItem();
    const moved = await moveToBoard(ids, board.id, groupId);
    if (moved > 0) toast.success(movedMessage(moved, board.name), { action: { label: "Open", onClick: () => router.push(`/boards/${board.id}`) } });
    if (moved === ids.length) clear();
  }, [moveToBoard, clear, router]);

  const commands = useMemo<RowCommands>(() => ({
    askDelete: ask,
    askDeleteMany: (ids) => {
      if (ids.length === 0 || tooMany(ids)) return;
      setDeleting(ids);
      const subitems = Boolean(apiRef.current.itemsById[ids[0]!]?.parentId);
      setDeleteWords({
        label: itemsLabel(ids.length, subitems ? "subitem" : "item"),
        detail: `Their ${subitems ? "updates go" : "subitems and updates go"} with them. You can undo this for a short while.`,
      });
    },
    moveMany: (ids, to) => {
      if (ids.length === 0 || tooMany(ids)) return;
      const ordered = inBoardOrder(ids);
      if (ordered.length <= CONFIRM_MOVE_OVER) return void runMove(ordered, to);
      setMoving({ ids: ordered, to });
      const { target } = to;
      const column = target.kind === "value" ? apiRef.current.itemColumns.find((c) => c.id === target.columnId)?.title : undefined;
      setMoveWords({
        count: ordered.length, to: to.name,
        detail: column ? `This changes their ${column}.` : "They go to the end of the group, with their subitems.",
      });
    },
    askMoveToBoard,
    duplicateMany: (ids) => {
      if (ids.length === 0 || busy.current) return;
      if (ids.length > DUPLICATE_LIMIT) return void toast(`Duplicate up to ${DUPLICATE_LIMIT} items at a time.`);
      busy.current = true;
      void (async () => {
        let ok = true;
        for (const id of inBoardOrder(ids)) if (!(await duplicateItem(id))) ok = false;
        busy.current = false;
        if (ok) clear();
      })();
    },
    updateMany: (ids, values) => {
      if (ids.length === 0 || tooMany(ids)) return;
      void bulkUpdate(ids, values).then((ok) => { if (ok) clear(); });
    },
  }), [ask, inBoardOrder, runMove, askMoveToBoard, duplicateItem, bulkUpdate, clear]);

  return (
    <RowCommandsContext value={commands}>
      {children}
      {deleteItem.dialog}
      <MoveToBoardDialog
        open={boarding !== null}
        onOpenChange={(open) => { if (!open) setBoarding(null); }}
        title={boardTitle}
        boards={otherBoards}
        onMove={async (board, groupId) => { if (boarding) await runMoveToBoard(boarding, board, groupId); }}
      />
      <AlertDialog open={deleting !== null} onOpenChange={(open) => { if (!open) setDeleting(null); }}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Delete {deleteWords.label}?</AlertDialogTitle>
            <AlertDialogDescription>{deleteWords.detail}</AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancel</AlertDialogCancel>
            <AlertDialogAction variant="destructive" onClick={() => { if (deleting) void runDelete(deleting); }}>Delete</AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
      <AlertDialog open={moving !== null} onOpenChange={(open) => { if (!open) setMoving(null); }}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Move {itemsLabel(moveWords.count)} to {moveWords.to}?</AlertDialogTitle>
            <AlertDialogDescription>{moveWords.detail}</AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancel</AlertDialogCancel>
            <AlertDialogAction onClick={() => { if (moving) void runMove(moving.ids, moving.to); }}>Move</AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </RowCommandsContext>
  );
}

interface RowMenuProps { item: Item; onOpen(): void; onRename(): void }

/** The ⋯ button after a row's name: the row's own menu. */
export function RowMenuButton({ item, onOpen, onRename, className }: RowMenuProps & { className?: string }) {
  // Keep the menu from pulling focus back to its button, which would end the rename at once.
  const skipFocus = useRef(false);
  return (
    <DropdownMenu modal={false}>
      <DropdownMenuTrigger asChild>
        <Button
          size="icon-xs"
          variant="ghost"
          aria-label={`${item.name} menu`}
          className={cn("shrink-0 text-muted-foreground hover:text-foreground pointer-coarse:size-11", className)}
          onClick={(e) => e.stopPropagation()}
        >
          <MoreHorizontalIcon />
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent
        align="start"
        onCloseAutoFocus={(e) => {
          if (skipFocus.current) {
            e.preventDefault();
            skipFocus.current = false;
          }
        }}
        // The menu is portaled, but React events still bubble to the cell and the grid.
        onClick={(e) => e.stopPropagation()}
        onKeyDown={(e) => e.stopPropagation()}
      >
        <RowMenuItems item={item} onOpen={onOpen} onRename={() => { skipFocus.current = true; onRename(); }} kit={DROPDOWN} bulk={false} />
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

/** Right-clicking a row opens the same menu at the pointer (or the bulk one, on a selected row among several). */
export function RowContextMenu({ item, onOpen, onRename, disabled, children }: RowMenuProps & { disabled?: boolean; children: ReactNode }) {
  const skipFocus = useRef(false);
  return (
    <ContextMenu modal={false}>
      <ContextMenuTrigger
        asChild
        disabled={disabled}
        // Inside a cell's editor, an input, or anything portaled from the row (a picker), the browser's own menu stays.
        // Stopping the event before the trigger sees it leaves the browser's default alone.
        onContextMenuCapture={(e) => { if (leaveToBrowser(e)) e.stopPropagation(); }}
        // A right press on a word would select it; the menu replaces that.
        onMouseDown={(e) => { if (e.button === 2 && !leaveToBrowser(e)) e.preventDefault(); }}
      >
        {children}
      </ContextMenuTrigger>
      <ContextMenuContent
        onCloseAutoFocus={(e) => {
          if (skipFocus.current) {
            e.preventDefault();
            skipFocus.current = false;
          }
        }}
        onClick={(e) => e.stopPropagation()}
        onKeyDown={(e) => e.stopPropagation()}
      >
        <RowMenuItems item={item} onOpen={onOpen} onRename={() => { skipFocus.current = true; onRename(); }} kit={CONTEXT} bulk />
      </ContextMenuContent>
    </ContextMenu>
  );
}

function leaveToBrowser(e: MouseEvent<HTMLElement>): boolean {
  const target = e.target;
  if (!(target instanceof Element) || !e.currentTarget.contains(target)) return true;
  return target.closest("input, textarea, select, [contenteditable=true], [data-radix-popper-content-wrapper]") !== null;
}

/** The two menus' building blocks, so one list (rowActions) draws in either. */
interface Kit {
  Item: ComponentType<{ variant?: "default" | "destructive"; disabled?: boolean; onSelect?(event: Event): void; children?: ReactNode }>;
  CheckboxItem: ComponentType<{ checked?: boolean; disabled?: boolean; onSelect?(event: Event): void; children?: ReactNode }>;
  Separator: ComponentType<object>;
  Sub: ComponentType<{ children?: ReactNode }>;
  SubTrigger: ComponentType<{ children?: ReactNode }>;
  SubContent: ComponentType<{ children?: ReactNode }>;
}
const DROPDOWN: Kit = {
  Item: DropdownMenuItem, CheckboxItem: DropdownMenuCheckboxItem, Separator: DropdownMenuSeparator,
  Sub: DropdownMenuSub, SubTrigger: DropdownMenuSubTrigger, SubContent: DropdownMenuSubContent,
};
const CONTEXT: Kit = {
  Item: ContextMenuItem, CheckboxItem: ContextMenuCheckboxItem, Separator: ContextMenuSeparator,
  Sub: ContextMenuSub, SubTrigger: ContextMenuSubTrigger, SubContent: ContextMenuSubContent,
};

/** Mounted only while a menu is open, so the selection is read then and rows don't re-render when it changes. */
function RowMenuItems({ item, onOpen, onRename, kit, bulk }: RowMenuProps & { kit: Kit; bulk: boolean }) {
  const api = useBoardApi();
  const commands = useRowCommands();
  const { selection } = useSelection();
  const drag = use(RowDragContext);
  const { groupBy } = useView();
  const options = useMoveOptions();
  const moveColumn = groupBy.kind === "groups" ? undefined : api.itemColumns.find((c) => c.id === groupBy.columnId);
  const moveOne = ({ target }: MoveOption) => {
    if (target.kind === "group") api.moveItem(item.id, target.groupId);
    else api.updateItem(item.id, { values: { [target.columnId]: target.value } });
  };
  const ids = bulk && selection.ids.size > 1 && selection.ids.has(item.id) ? [...selection.ids] : null;
  const actions = rowActions(item, {
    moves: options.map((o) => ({
      id: o.id, name: o.name, color: o.color, current: isAtTarget(item, o.target, api.itemColumns),
      run: () => (ids ? commands.moveMany(ids, o) : moveOne(o)),
    })),
    moveLabel: moveColumn ? `Move to ${lowerFirst(moveColumn.title)}` : "Move to group",
    bulkCount: ids?.length ?? 0,
    open: onOpen,
    rename: onRename,
    duplicate: () => (ids ? commands.duplicateMany(ids) : void api.duplicateItem(item.id)),
    copyLink: () => void copyLink(`/boards/${api.board.id}?item=${item.id}`),
    moveToBoard: () => commands.askMoveToBoard(ids ?? [item.id]),
    delete: () => (ids ? commands.askDeleteMany(ids) : commands.askDelete(item)),
    // Only where rows can be reordered (the board's groups): off at the group's ends and while a sort is on.
    steps: drag?.enabled && drag.reorder
      ? { up: drag.canStep(item.id, -1), down: drag.canStep(item.id, 1), run: (step) => drag.step(item.id, step) }
      : undefined,
  });
  return <>{actions.map((action) => <RowMenuEntry key={action.key} action={action} kit={kit} />)}</>;
}

function RowMenuEntry({ action, kit }: { action: RowAction; kit: Kit }) {
  if (action.kind === "separator") return <kit.Separator />;
  const Icon = action.icon;
  if (action.kind === "action") {
    return (
      <kit.Item variant={action.destructive ? "destructive" : "default"} disabled={action.disabled} onSelect={action.run}>
        <Icon />
        {action.label}
      </kit.Item>
    );
  }
  return (
    <kit.Sub>
      <kit.SubTrigger>
        <Icon />
        {action.label}
      </kit.SubTrigger>
      <kit.SubContent>
        {action.groups.map((g) => (
          <kit.CheckboxItem key={g.id} checked={g.current} disabled={g.current} onSelect={g.run}>
            <span aria-hidden className="size-3 shrink-0 rounded-sm" style={{ backgroundColor: solidColor(g.color) }} />
            <span className="truncate">{g.name}</span>
          </kit.CheckboxItem>
        ))}
        {action.board ? (
          <>
            <kit.Separator />
            <kit.Item onSelect={action.board.run}>
              <action.board.icon />
              {action.board.label}
            </kit.Item>
          </>
        ) : null}
      </kit.SubContent>
    </kit.Sub>
  );
}
