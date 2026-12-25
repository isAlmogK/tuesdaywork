"use client";

import { CalendarDaysIcon, ChartGanttIcon, ChevronDownIcon, ClipboardListIcon, PlusIcon, XIcon } from "lucide-react";
import { useEffect, useState } from "react";
import { toast } from "sonner";
import {
  AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription,
  AlertDialogFooter, AlertDialogHeader, AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { Button } from "@/components/ui/button";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import { useUiCall } from "@/lib/call-context";
import { cn } from "@/lib/utils";
import { useBoardApi } from "./board-context";
import { setBoardUrl, useBoardUrl } from "./url-actions";
import {
  hasAddedView, isGoalsBoard, shownView, viewParam, viewsToAdd, withAddedView, withoutAddedView,
  type AddableView, type AddedView, type BoardViewKind,
} from "./url-state";

/** The board's view tabs, in order. A new view adds its name to BOARD_VIEWS (url-state.ts) and an entry here. */
export const VIEW_TABS: { view: BoardViewKind; label: string }[] = [
  { view: "goals", label: "Goals" },
  { view: "table", label: "Table" },
  { view: "kanban", label: "Kanban" },
  { view: "calendar", label: "Calendar" },
  { view: "timeline", label: "Timeline" },
  { view: "form", label: "Form" },
];

const ADD_VIEW_ITEMS: Record<AddableView, { label: string; icon: typeof PlusIcon }> = {
  calendar: { label: "Calendar", icon: CalendarDaysIcon },
  timeline: { label: "Timeline", icon: ChartGanttIcon },
  form: { label: "Form", icon: ClipboardListIcon },
};

const label = (view: BoardViewKind) => VIEW_TABS.find((t) => t.view === view)!.label;
export const removeViewTitle = (view: AddedView) => `Remove the ${label(view)} view?`;
export const REMOVE_VIEW_BODY = "The items and their dates stay. Anyone can add it again.";

/**
 * Underlined text tabs that sit on the board header's bottom border. Table and Kanban are on every board but a goals
 * board, which has Goals in their place (isGoalsBoard). Calendar and Timeline show once added from Add view, and Form
 * once the board has a form (or the Form view is open). Add view, after the tabs, lists what the board doesn't have
 * yet (never Goals, and nothing on a goals board). A goals board whose only tab is Goals has no tab row at all. The open Calendar or Timeline tab has a menu with Remove view. The forms are listed again when the view or the open form changes, so adding or deleting one in the
 * form editor shows here.
 */
export function ViewSwitcher() {
  const url = useBoardUrl();
  const api = useBoardApi();
  const boardId = api.board.id;
  const boardViews = api.board.views;
  const { call } = useUiCall();
  const [hasForms, setHasForms] = useState<boolean | null>(null);
  const [adding, setAdding] = useState(false);
  const view = shownView(url.view, boardViews);
  const goalsBoard = isGoalsBoard(boardViews);

  useEffect(() => {
    let live = true;
    void call("forms.list", { boardId }).then((res) => {
      // If the list can't load, offer Form in Add view rather than showing neither the tab nor the item.
      if (live) setHasForms(res.ok ? res.data.forms.length > 0 : false);
    });
    return () => {
      live = false;
    };
  }, [call, boardId, url.view, url.form]);

  async function addForm() {
    setAdding(true);
    const res = await call("forms.create", { boardId });
    setAdding(false);
    if (!res.ok) return void toast.error(res.message);
    setHasForms(true);
    setBoardUrl({ view: viewParam("form", boardViews), form: res.data.id, item: null }, "push");
  }

  async function addView(added: AddableView) {
    if (added === "form") return void addForm();
    // Shown at once (use-board puts it back with a toast if refused, and the URL then falls back to the default view).
    const next = withAddedView(boardViews, added);
    void api.setBoardViews(next);
    setBoardUrl({ view: viewParam(added, next), form: null }, "push");
  }

  function removeView(removed: AddedView) {
    const next = withoutAddedView(boardViews, removed);
    void api.setBoardViews(next);
    // The open view goes: show the board's default.
    if (view === removed) setBoardUrl({ view: null });
  }

  const showForm = hasForms === true || view === "form";
  const tabs = VIEW_TABS.filter((tab) => {
    if (tab.view === "form") return showForm;
    if (tab.view === "goals" || tab.view === "calendar" || tab.view === "timeline") return hasAddedView(boardViews, tab.view);
    // Table and Kanban: not on a goals board, whose items show only as goal cards.
    return !goalsBoard;
  });
  // Form is offered only once the forms are listed (and not while the Form view is open).
  const toAdd = viewsToAdd(boardViews, hasForms !== false || view === "form");
  if (goalsBoard && tabs.length === 1) return null;
  return (
    <div className="flex h-9 items-end gap-5">
      <div role="tablist" aria-label="Board views" className="flex h-full items-end gap-5">
        {tabs.map((tab) => {
          const selected = view === tab.view;
          // Goals is what makes a goals board, so it has no Remove view.
          const removable = selected && (tab.view === "calendar" || tab.view === "timeline");
          return (
            <div
              key={tab.view}
              className={cn(
                "-mb-px flex h-full items-center gap-0.5 border-b-2 transition-colors duration-100",
                selected ? "border-primary" : "border-transparent",
              )}
            >
              <button
                type="button"
                role="tab"
                aria-selected={selected}
                className={cn(
                  "flex h-full items-center rounded-t-sm px-0.5 text-sm font-medium transition-colors duration-100 outline-none focus-visible:ring-2 focus-visible:ring-ring",
                  selected ? "text-foreground" : "text-muted-foreground hover:text-foreground",
                )}
                onClick={() => setBoardUrl({ view: viewParam(tab.view, boardViews), ...(tab.view === "form" ? { item: null } : { form: null }) })}
              >
                {tab.label}
              </button>
              {removable ? <AddedViewMenu view={tab.view as AddedView} onRemove={removeView} /> : null}
            </div>
          );
        })}
      </div>
      {toAdd.length > 0 ? (
        <DropdownMenu modal={false}>
          <DropdownMenuTrigger asChild>
            <Button size="sm" variant="ghost" className="self-center text-muted-foreground" disabled={adding}>
              <PlusIcon /> Add view
            </Button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="start">
            {toAdd.map((added) => {
              const { label: itemLabel, icon: Icon } = ADD_VIEW_ITEMS[added];
              return (
                <DropdownMenuItem key={added} onSelect={() => void addView(added)}>
                  <Icon /> {itemLabel}
                </DropdownMenuItem>
              );
            })}
          </DropdownMenuContent>
        </DropdownMenu>
      ) : null}
    </div>
  );
}

/** The open added view's menu, beside its tab: Remove view (confirm; it only hides the tab). */
function AddedViewMenu({ view, onRemove }: { view: AddedView; onRemove(view: AddedView): void }) {
  const [confirming, setConfirming] = useState(false);
  const name = `${label(view)} view menu`;
  return (
    <>
      <DropdownMenu modal={false}>
        <Tooltip>
          <TooltipTrigger asChild>
            <DropdownMenuTrigger asChild>
              <Button size="icon-xs" variant="ghost" aria-label={name} className="text-muted-foreground pointer-coarse:size-9">
                <ChevronDownIcon />
              </Button>
            </DropdownMenuTrigger>
          </TooltipTrigger>
          <TooltipContent>{name}</TooltipContent>
        </Tooltip>
        <DropdownMenuContent align="start">
          <DropdownMenuItem onSelect={() => setConfirming(true)}>
            <XIcon /> Remove view
          </DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>
      <AlertDialog open={confirming} onOpenChange={setConfirming}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>{removeViewTitle(view)}</AlertDialogTitle>
            <AlertDialogDescription>{REMOVE_VIEW_BODY}</AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancel</AlertDialogCancel>
            <AlertDialogAction onClick={() => onRemove(view)}>Remove view</AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </>
  );
}
