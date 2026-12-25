"use client";

import { CopyIcon, DownloadIcon, EyeIcon, EyeOffIcon, Link2Icon, MoreHorizontalIcon, PencilIcon, PlusIcon, Trash2Icon } from "lucide-react";
import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { AutomateButton } from "@/automations/automate-button";
import { AppearancePicker } from "@/components/appearance/appearance-picker";
import { DeleteBoardDialog, useDeleteBoard } from "@/components/delete-board-dialog";
import { hideFromMyWorkLabel, useHideFromMyWork } from "@/components/hide-from-my-work";
import { InlineEdit } from "@/components/inline-edit";
import { copyLink, useDuplicateBoard } from "@/components/menu-actions";
import type { Shortcut } from "@/components/shell/shortcuts-button";
import { Button } from "@/components/ui/button";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import { uiFor } from "@/columns/registry";
import { computedValue } from "@/columns/shared/computed";
import { FormView } from "@/forms/form-view";
import { useUiCall } from "@/lib/call-context";
import { usePhone } from "@/lib/use-phone";
import { cn } from "@/lib/utils";
import type { Column, Item } from "@/lib/types";
import { BoardProvider, useBoardApi } from "./board-context";
import { CalendarColumnMenu } from "./calendar/calendar-column-menu";
import { CalendarView } from "./calendar/calendar-view";
import { BoardGoals } from "./goals/board-goals";
import { GoalDialog } from "./goals/goal-dialog";
import { GoalsView } from "./goals/goals-view";
import { KanbanView } from "./kanban/kanban-view";
import { BoardList } from "./list/board-list";
import { ItemPanel } from "./panel/item-panel";
import { SelectionProvider } from "./selection-context";
import { BoardTable } from "./table/board-table";
import { BulkBar } from "./table/bulk-bar";
import { RowCommandsProvider } from "./table/row-menu";
import { TimelineColumnMenu } from "./timeline/timeline-column-menu";
import { TimelineView } from "./timeline/timeline-view";
import { BoardToolbar } from "./toolbar/board-toolbar";
import { GroupByMenu } from "./toolbar/group-by-menu";
import { NEW_ITEM_NAME, firstGroupId } from "./new-item";
import { openItem, useBoardUrl } from "./url-actions";
import { isGoalsBoard, shownView, type BoardViewKind } from "./url-state";
import { useBoard, type BoardData } from "./use-board";
import { applyView } from "./view/apply";
import { defaultKanbanGroupBy, resolveGroupBy } from "./view/group-by";
import type { GroupBy } from "./view/types";
import { useBoardView } from "./view/use-view";
import { ViewProvider, type ViewApi } from "./view/view-context";
import { ViewSwitcher } from "./view-switcher";

const BOARD_GROUPS: GroupBy = { kind: "groups" };

// What takes the place of Hide and Group by in the toolbar: the Calendar's Date column; the Timeline's column, with
// Group by (its sections are the table's) and without Hide; nothing on Goals (its sections are the board's groups).
const VIEW_CONTROLS: Partial<Record<BoardViewKind, ReactNode>> = {
  goals: <></>,
  calendar: <CalendarColumnMenu />,
  timeline: <><TimelineColumnMenu /><GroupByMenu /></>,
};

// The table's grid keys (board-table.tsx onKeyDown).
const TABLE_SHORTCUTS: Shortcut[] = [
  { keys: ["↑", "↓", "←", "→"], label: "Move between cells" },
  { keys: ["Enter"], label: "Edit the cell" },
  { keys: ["x"], label: "Select the row" },
  { keys: ["Esc"], label: "Stop editing, or clear the selection" },
];

export function BoardView({ initial, hiddenFromMyWork = false }: {
  initial: BoardData;
  /** The board is hidden from the user's own My Work (the menu offers Show in my My Work). */
  hiddenFromMyWork?: boolean;
}) {
  const api = useBoard(initial);
  const url = useBoardUrl();
  // An added view the board doesn't have (an old link, or one just removed) shows the table.
  const shown = shownView(url.view, api.board.views);
  const { view, setView } = useBoardView(api.board.id, api.me);
  // The Calendar has no sections (Group by doesn't apply): it places the view's flat list by date. The Timeline's
  // sections are the table's. Goals' sections are the board's groups.
  const groupBy = useMemo(
    () => shown === "calendar" || shown === "goals" ? BOARD_GROUPS : resolveGroupBy(view.groupBy, api.itemColumns, shown === "kanban" ? defaultKanbanGroupBy(api.itemColumns) : BOARD_GROUPS),
    [view.groupBy, api.itemColumns, shown],
  );
  const sortKey = useCallback((columnId: string, item: Item) => {
    const column = api.itemColumns.find((c) => c.id === columnId);
    const ui = column ? uiFor(column.type) : undefined;
    return column && ui ? ui.sortValue(item.values[column.id], column, item, api.cellContext) : null;
  }, [api.itemColumns, api.cellContext]);
  const computed = useCallback((item: Item, column: Column) => computedValue(column, item, api.cellContext), [api.cellContext]);
  const result = useMemo(
    () => applyView({ view, groupBy, board: api.board, items: api.items, itemColumns: api.itemColumns, members: api.members, me: api.me, today: new Date(), sortKey, computed }),
    [view, groupBy, api.board, api.items, api.itemColumns, api.members, api.me, sortKey, computed],
  );
  const hidden = useMemo(() => new Set(view.hidden), [view.hidden]);
  const columns = useMemo(() => api.itemColumns.filter((c) => !hidden.has(c.id)), [api.itemColumns, hidden]);
  const subColumns = useMemo(() => api.subitemColumns.filter((c) => !hidden.has(c.id)), [api.subitemColumns, hidden]);
  const viewApi = useMemo<ViewApi>(() => ({ view, groupBy, setView }), [view, groupBy, setView]);
  // On a phone the Table view is a list (board/list): no grid, selection, bulk bar or drag.
  const phone = usePhone();

  // New item: adds "New item" to the first group, then opens its name in the table (or its panel in other views and
  // in the phone's list). On Goals it is New goal, which opens the goal dialog for the first group; a group's own New
  // goal opens it for that group.
  const [renameItemId, setRenameItemId] = useState<string | null>(null);
  const [newGoalIn, setNewGoalIn] = useState<string | null>(null);
  const firstGroup = firstGroupId(api.board.groups);
  const { createItem } = api;
  const newItem = useCallback(async (inGroup?: string) => {
    const groupId = inGroup ?? firstGroup;
    if (!groupId) return;
    if (shown === "goals") return setNewGoalIn(groupId);
    const id = await createItem({ groupId, name: NEW_ITEM_NAME });
    if (!id) return;
    if (shown === "table" && !phone) setRenameItemId(id);
    else openItem(id);
  }, [firstGroup, createItem, shown, phone]);

  return (
    <BoardProvider value={api}>
      <ViewProvider value={viewApi}>
        <div className="flex h-full flex-col">
          <BoardHeader hiddenFromMyWork={hiddenFromMyWork} />
          {shown === "form" ? (
            <FormView />
          ) : (
            <>
              <BoardToolbar
                onNewItem={() => void newItem()}
                canAddItem={firstGroup !== null}
                shortcuts={shown === "table" ? TABLE_SHORTCUTS : undefined}
                viewControls={VIEW_CONTROLS[shown]}
                newItemLabel={shown === "goals" ? "New goal" : undefined}
                searchOnly={shown === "goals"}
              />
              {shown === "goals" ? (
                <>
                  <GoalsView sections={result.sections} subitems={result.subitems} columns={columns} onNewGoal={(groupId) => void newItem(groupId)} />
                  <GoalDialog open={newGoalIn !== null} onOpenChange={(open) => { if (!open) setNewGoalIn(null); }} goal={{ groupId: newGoalIn ?? "" }} />
                </>
              ) : shown === "kanban" ? (
                <KanbanView sections={result.sections} columns={columns} />
              ) : shown === "calendar" ? (
                <CalendarView items={result.items} />
              ) : shown === "timeline" ? (
                <TimelineView sections={result.sections} />
              ) : phone ? (
                // md:hidden and the table's max-md:hidden follow the same 768px line as usePhone, so whichever one the
                // first render (false on the server) mounts, the wrong one never paints.
                <div className="flex min-h-0 flex-1 flex-col md:hidden">
                  <BoardList sections={result.sections} subitems={result.subitems} columns={columns} />
                </div>
              ) : (
                // The selection lives with the Table view and this board: switching view or board forgets it.
                <SelectionProvider key={api.board.id}>
                  <RowCommandsProvider>
                    <div className="relative flex min-h-0 flex-1 flex-col max-md:hidden">
                      <BoardTable
                        sections={result.sections}
                        subitems={result.subitems}
                        columns={columns}
                        subColumns={subColumns}
                        renameItemId={renameItemId}
                        onRenameStarted={() => setRenameItemId(null)}
                      />
                      <BulkBar />
                    </div>
                  </RowCommandsProvider>
                </SelectionProvider>
              )}
            </>
          )}
          <ItemPanel />
        </div>
      </ViewProvider>
    </BoardProvider>
  );
}

/** Name, the goals that count the board, and save state; quiet actions on the right, then the view tabs on the bottom border. */
function BoardHeader({ hiddenFromMyWork }: { hiddenFromMyWork: boolean }) {
  const api = useBoardApi();
  // The menu's Rename starts the same edit a double-click on the name does.
  const [renaming, setRenaming] = useState(false);
  return (
    <div className="shrink-0 border-b px-4 md:px-8">
      <div className="flex h-12 items-center gap-3">
        <AppearancePicker
          name={api.board.name}
          icon={api.board.icon}
          color={api.board.color}
          size="md"
          onChange={(patch) => void api.setBoardAppearance(patch)}
        />
        {/* The name takes the room that's left and truncates; on a phone the actions shrink to icons, and New group moves into the menu. */}
        <h1 className="min-w-0 text-lg font-semibold">
          <InlineEdit
            value={api.board.name}
            label="Board name"
            editing={renaming}
            onEditingChange={setRenaming}
            onSave={(name) => void api.renameBoard(name)}
          />
        </h1>
        <BoardGoals goals={api.countedBy} />
        <SaveState pending={api.pendingCount} refused={api.refusedCount} />
        <div className="ml-auto flex shrink-0 items-center gap-1">
          <AutomateButton onlyWithRules={isGoalsBoard(api.board.views)} />
          <Button size="sm" variant="ghost" className="max-sm:hidden" onClick={() => void api.createGroup("New group")}>
            <PlusIcon /> New group
          </Button>
          <BoardMenu hiddenFromMyWork={hiddenFromMyWork} onRename={() => setRenaming(true)} />
        </div>
      </div>
      <ViewSwitcher />
    </div>
  );
}

/**
 * The header's menu: Rename, Duplicate, Copy link, Export to CSV, Hide from my My Work (or Show), and Delete board (confirm, then Undo
 * in the toast; the page goes to My Work).
 */
function BoardMenu({ hiddenFromMyWork, onRename }: { hiddenFromMyWork: boolean; onRename(): void }) {
  const api = useBoardApi();
  const { call, otherTeam } = useUiCall();
  const deleteBoard = useDeleteBoard(call);
  const setHidden = useHideFromMyWork(call);
  const duplicate = useDuplicateBoard();
  const [confirming, setConfirming] = useState(false);
  // Keep the menu from pulling focus back to its button, which would end the rename at once.
  const skipFocus = useRef(false);
  return (
    <>
      <DropdownMenu modal={false}>
        <Tooltip>
          <TooltipTrigger asChild>
            <DropdownMenuTrigger asChild>
              <Button size="icon-sm" variant="ghost" aria-label="Board menu" className="pointer-coarse:size-11">
                <MoreHorizontalIcon />
              </Button>
            </DropdownMenuTrigger>
          </TooltipTrigger>
          <TooltipContent>Board menu</TooltipContent>
        </Tooltip>
        <DropdownMenuContent
          align="end"
          onCloseAutoFocus={(e) => {
            if (skipFocus.current) {
              e.preventDefault();
              skipFocus.current = false;
            }
          }}
        >
          {/* Below 640px the header has no New group button: it is here, so the name keeps its room. */}
          <DropdownMenuItem className="sm:hidden" onSelect={() => void api.createGroup("New group")}>
            <PlusIcon />
            New group
          </DropdownMenuItem>
          <DropdownMenuItem onSelect={() => { skipFocus.current = true; onRename(); }}>
            <PencilIcon />
            Rename
          </DropdownMenuItem>
          {/* Duplicate runs as the active team; another team's board (My Work's sheet) doesn't offer it. */}
          {otherTeam ? null : (
            <DropdownMenuItem onSelect={() => void duplicate(api.board.id)}>
              <CopyIcon />
              Duplicate
            </DropdownMenuItem>
          )}
          <DropdownMenuItem onSelect={() => void copyLink(`/boards/${api.board.id}`)}>
            <Link2Icon />
            Copy link
          </DropdownMenuItem>
          {/* The download runs as the active team too. */}
          {otherTeam ? null : (
            <DropdownMenuItem asChild>
              <a href={`/api/boards/${api.board.id}/csv`}>
                <DownloadIcon />
                Export to CSV
              </a>
            </DropdownMenuItem>
          )}
          <DropdownMenuSeparator />
          <DropdownMenuItem onSelect={() => void setHidden(api.board.id, !hiddenFromMyWork)}>
            {hiddenFromMyWork ? <EyeIcon /> : <EyeOffIcon />}
            {hideFromMyWorkLabel(hiddenFromMyWork)}
          </DropdownMenuItem>
          <DropdownMenuSeparator />
          <DropdownMenuItem variant="destructive" onSelect={() => setConfirming(true)}>
            <Trash2Icon />
            Delete board
          </DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>
      <DeleteBoardDialog
        name={api.board.name}
        itemCount={api.items.filter((i) => i.parentId === null).length}
        open={confirming}
        onOpenChange={setConfirming}
        onConfirm={() => void deleteBoard({ id: api.board.id, name: api.board.name })}
      />
    </>
  );
}

/**
 * "Saving…" while changes are in flight, then "Saved" for two seconds. Idle, "Saved" stays in the live region for
 * screen readers (and the e2e tests) but is hidden on screen, so the header isn't permanently busy. After a refused
 * change it never says Saved: the toast says why, and the live region says "Not saved" until the next change.
 */
function SaveState({ pending, refused }: { pending: number; refused: number }) {
  const [justSaved, setJustSaved] = useState(false);
  const [failed, setFailed] = useState(false);
  const wasSaving = useRef(false);
  const refusedBefore = useRef(refused);
  useEffect(() => {
    if (pending > 0) {
      wasSaving.current = true;
      return;
    }
    if (!wasSaving.current) return;
    wasSaving.current = false;
    const refusedNow = refused !== refusedBefore.current;
    refusedBefore.current = refused;
    setFailed(refusedNow);
    if (refusedNow) return;
    setJustSaved(true);
    const timer = setTimeout(() => setJustSaved(false), 2000);
    return () => clearTimeout(timer);
  }, [pending, refused]);
  const saving = pending > 0;
  return (
    <span data-testid="save-state" aria-live="polite" className={cn("shrink-0 text-xs text-muted-foreground", !saving && !justSaved && "sr-only")}>
      {saving ? "Saving…" : failed ? "Not saved" : "Saved"}
    </span>
  );
}
