"use client";

import { DragDropProvider, PointerSensor, useDraggable, useDroppable } from "@dnd-kit/react";
import type { DragMoveEvent } from "@dnd-kit/react";
import {
  ArrowDownIcon, ArrowUpIcon, CheckIcon, ChevronDownIcon, ChevronRightIcon, FilePlusIcon, FileTextIcon, FileUpIcon, FolderPlusIcon, PaletteIcon, PencilIcon, PlusIcon,
  TargetIcon, Trash2Icon,
} from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useId, useMemo, useRef, useState } from "react";
import { toast } from "sonner";
import { AppearancePicker } from "@/components/appearance/appearance-picker";
import { useAppearance } from "@/components/appearance/use-appearance";
import { DeleteBoardDialog, useDeleteBoard } from "@/components/delete-board-dialog";
import { DeleteFolderDialog, useDeleteFolder } from "@/components/delete-folder-dialog";
import { countsOf } from "@/components/delete-workspace";
import { DeleteWorkspaceDialog, useDeleteWorkspace } from "@/components/delete-workspace-dialog";
import { useHideFromMyWork } from "@/components/hide-from-my-work";
import { InlineInput } from "@/components/inline-edit";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import type { SidebarBoard, SidebarWorkspace } from "@/lib/types";
import { cn } from "@/lib/utils";
import { uiCall } from "@/server/ui-call";
import {
  MAX_FOLDER_DEPTH, applyDrop, dropZone, folderOptions, planDrop, planMoveTo, planStep, sidebarTree,
  type DropPlan, type DropZone, type EntryRef, type FolderNode,
} from "./sidebar-order";
import { DROP, DocsAndFiles, NEST, RowMenu, SidebarNodes, SidebarRowsProvider, parseEntryKey, type SidebarRowsApi } from "./sidebar-tree";

/** The row under the pointer and where on it the drag would land; null over the dragged row itself. */
function landing(operation: DragMoveEvent["operation"]): { source: EntryRef; target: EntryRef; key: string; zone: DropZone } | null {
  const source = parseEntryKey(operation.source?.id);
  const target = parseEntryKey(operation.target?.id);
  const element = (operation.target as { element?: Element } | null)?.element;
  if (!source || !target || !element || String(operation.source!.id) === String(operation.target!.id)) return null;
  const zone = dropZone(operation.position.current.y, element.getBoundingClientRect(), target.kind);
  return { source, target, key: String(operation.target!.id), zone };
}

/** The folders holding the open page (a folder, a board or a doc), so it shows on load. */
function foldersAround(ws: SidebarWorkspace, pathname: string): Set<string> {
  const [, kind, id] = pathname.split("/");
  let folderId: string | null = null;
  if (kind === "folders") folderId = id ?? null;
  if (kind === "boards") folderId = ws.boards.find((b) => b.id === id)?.folderId ?? null;
  if (kind === "docs") folderId = ws.docs.find((d) => d.id === id)?.folderId ?? null;
  const open = new Set<string>();
  const byId = new Map(ws.folders.map((f) => [f.id, f]));
  for (let cur = folderId; cur && byId.has(cur) && !open.has(cur); cur = byId.get(cur)!.parentId) open.add(cur);
  return open;
}

const REFUSED = {
  too_deep: `Folders nest at most ${MAX_FOLDER_DEPTH} levels deep.`,
  into_itself: "A folder can't go inside itself.",
};

export function SidebarWorkspaceSection({ workspace, pathname, hiddenBoardIds, dragKey, dropZone: wsDrop, canStep, onStep, open, onOpenChange, canDelete }: {
  workspace: SidebarWorkspace; pathname: string;
  /** Whether its boards, folders, docs and files show; the sidebar remembers it (workspace-open.ts). */
  open: boolean;
  onOpenChange(open: boolean): void;
  /** Admins see Import a board and Delete workspace in its menu. */
  canDelete: boolean;
  /** Boards hidden from the user's own My Work. */
  hiddenBoardIds: Set<string>;
  /** The workspace's id in the sidebar's workspace drag (sidebar.tsx); its name is what you pick up. */
  dragKey: string;
  /** Where a dragged workspace would land against this one. */
  dropZone: "before" | "after" | null;
  canStep(dir: -1 | 1): boolean;
  onStep(dir: -1 | 1): void;
}) {
  const router = useRouter();
  const hintId = useId();
  // No drag while the name is being renamed, so holding the pointer in its input selects text.
  const [renaming, setRenaming] = useState(false);
  const { ref: wsDropRef } = useDroppable({ id: dragKey });
  const { ref: wsDragRef, isDragging: wsDragging } = useDraggable({ id: dragKey, disabled: renaming });
  const setHidden = useHideFromMyWork(uiCall);
  // Only a change is saved, so a click on an open workspace's name doesn't rewrite the cookie.
  const setOpen = (next: boolean) => { if (next !== open) onOpenChange(next); };
  const deleteWorkspace = useDeleteWorkspace(uiCall);
  const [confirmingDelete, setConfirmingDelete] = useState(false);
  // Which board the inline name field makes: a plain one, or a goals board (template "goals", named "Goals" to start).
  const [adding, setAdding] = useState<false | "board" | "goals">(false);
  const [addingFolder, setAddingFolder] = useState(false);
  const [picking, setPicking] = useState(false);
  // Set before a menu item opens something that takes focus (rename, the icon picker, a new board or folder's name).
  const skipFocus = useRef(false);
  // A move shows at once and holds until the server's next sidebar arrives (a new `workspace`), or rolls back.
  const [optimistic, setOptimistic] = useState<{ base: SidebarWorkspace; ws: SidebarWorkspace } | null>(null);
  const current = optimistic?.base === workspace ? optimistic.ws : workspace;
  const tree = useMemo(() => sidebarTree(current), [current]);
  const [openFolders, setOpenFolders] = useState(() => foldersAround(workspace, pathname));
  const [drop, setDrop] = useState<SidebarRowsApi["drop"]>(null);
  const [moving, setMoving] = useState<SidebarBoard | null>(null);
  const [deleting, setDeleting] = useState<{ board: SidebarBoard; items: number | null } | null>(null);
  const deleteBoard = useDeleteBoard(uiCall);
  const [deletingFolder, setDeletingFolder] = useState<FolderNode | null>(null);
  const deleteFolder = useDeleteFolder(uiCall);
  const [look, change] = useAppearance(workspace, async (patch) => {
    const res = await uiCall("workspaces.update", { workspaceId: workspace.id, ...patch });
    if (!res.ok) toast.error(res.message);
    return res.ok;
  });
  const href = `/workspaces/${workspace.id}`;
  const active = pathname === href;

  async function rename(name: string) {
    const res = await uiCall("workspaces.update", { workspaceId: workspace.id, name });
    if (!res.ok) toast.error(res.message);
    router.refresh();
  }

  async function createBoard(name: string) {
    const goals = adding === "goals";
    setAdding(false);
    const res = await uiCall("boards.create", { workspaceId: workspace.id, name, ...(goals ? { template: "goals" as const } : {}) });
    if (!res.ok) return void toast.error(res.message);
    router.push(`/boards/${res.data.id}`);
    router.refresh();
  }

  async function createDoc() {
    const res = await uiCall("docs.create", { workspaceId: workspace.id, title: "Untitled" });
    if (!res.ok) return void toast.error(res.message);
    router.push(`/docs/${res.data.id}`);
    router.refresh();
  }

  async function createFolder(name: string) {
    setAddingFolder(false);
    const res = await uiCall("folders.create", { workspaceId: workspace.id, name });
    if (!res.ok) return void toast.error(res.message);
    router.refresh();
  }

  async function renameBoard(boardId: string, name: string) {
    const res = await uiCall("boards.update", { boardId, name });
    if (!res.ok) toast.error(res.message);
    router.refresh();
  }

  /** Shows the move, then saves it: the moved entry with its parent, then any siblings that renumber. */
  async function commit(entry: EntryRef, plan: DropPlan) {
    setOptimistic({ base: workspace, ws: applyDrop(current, entry, plan) });
    const parent = plan.parentFolderId;
    if (parent) setOpenFolders((s) => new Set(s).add(parent));
    const saves = [
      () => entry.kind === "board"
        ? uiCall("boards.update", { boardId: entry.id, folderId: plan.parentFolderId, position: plan.position })
        : uiCall("folders.update", { folderId: entry.id, parentId: plan.parentFolderId, position: plan.position }),
      ...plan.renumber.map((r) => () => r.kind === "board"
        ? uiCall("boards.update", { boardId: r.id, position: r.position })
        : uiCall("folders.update", { folderId: r.id, position: r.position })),
    ];
    for (const save of saves) {
      const res = await save();
      if (!res.ok) {
        setOptimistic(null);
        toast.error(`We couldn't move that. ${res.message}`);
        break;
      }
    }
    router.refresh();
  }

  function apply(entry: EntryRef, plan: ReturnType<typeof planDrop>) {
    if (!plan) return;
    if ("error" in plan) return void toast.error(REFUSED[plan.error]);
    void commit(entry, plan);
  }

  function startDelete(board: SidebarBoard) {
    setDeleting({ board, items: null });
    void uiCall("items.list", { boardId: board.id }).then((res) => {
      if (res.ok) setDeleting((d) => (d?.board.id === board.id ? { ...d, items: res.data.items.length } : d));
    });
  }

  const rows: SidebarRowsApi = {
    pathname, drop, hintId,
    isOpen: (id) => openFolders.has(id),
    toggle: (id) => setOpenFolders((s) => {
      const next = new Set(s);
      if (!next.delete(id)) next.add(id);
      return next;
    }),
    canStep: (entry, dir) => planStep(current, entry, dir) !== null,
    step: (entry, dir) => apply(entry, planStep(current, entry, dir)),
    moveBoard: setMoving,
    deleteBoard: startDelete,
    deleteFolder: setDeletingFolder,
    isHiddenFromMyWork: (boardId) => hiddenBoardIds.has(boardId),
    setHiddenFromMyWork: (boardId, hidden) => void setHidden(boardId, hidden),
    renameBoard: (boardId, name) => void renameBoard(boardId, name),
  };

  return (
    <div ref={wsDropRef} className={cn("relative mt-1 rounded-md", wsDrop && DROP[wsDrop])}>
      <div className={cn("group group/row flex h-8 pointer-coarse:h-11 items-center gap-1 rounded-md pr-1 hover:bg-sidebar-active", active && "bg-sidebar-active text-foreground", wsDragging && "opacity-60")}>
        <Button size="icon-xs" variant="ghost" aria-label={`Toggle ${workspace.name}`} aria-expanded={open} onClick={() => setOpen(!open)}>
          {open ? <ChevronDownIcon /> : <ChevronRightIcon />}
        </Button>
        <AppearancePicker name={workspace.name} icon={look.icon} color={look.color} onChange={change} open={picking} onOpenChange={setPicking} tabIndex={-1} />
        {/* The name is what you pick up to reorder workspaces; the menu moves it up or down without dragging. */}
        {/* The drag ref sits on the link, not a wrapper: while renaming, dnd-kit marks its element aria-disabled,
            which would make the rename input read as disabled (the board rows do the same). */}
        <div className="min-w-0 flex-1">
          {renaming ? (
            <InlineInput
              defaultValue={workspace.name}
              ariaLabel="Workspace name"
              className="text-sm font-medium"
              onSubmit={(name) => {
                setRenaming(false);
                void rename(name);
              }}
              onCancel={() => setRenaming(false)}
            />
          ) : (
            <Link
              ref={wsDragRef}
              href={href}
              role="link"
              aria-current={active ? "page" : undefined}
              title={`${workspace.name} (double-click to rename)`}
              draggable={false}
              onClick={() => setOpen(true)}
              onDoubleClick={(e) => {
                e.preventDefault();
                setRenaming(true);
              }}
              className="block truncate text-sm font-medium"
            >
              {workspace.name}
            </Link>
          )}
        </div>
        <Button
          size="icon-xs"
          variant="ghost"
          aria-label={`New board in ${workspace.name}`}
          // Hover-only: keyboard users reach New board, New doc and New folder in the workspace menu.
          tabIndex={-1}
          className="opacity-0 group-hover:opacity-100 focus-visible:opacity-100"
          onClick={() => {
            setOpen(true);
            setAdding("board");
          }}
        >
          <PlusIcon />
        </Button>
        <DropdownMenu modal={false}>
          <DropdownMenuTrigger asChild>
            <Button
              size="icon-xs"
              variant="ghost"
              aria-label={`Add doc or folder to ${workspace.name}`}
              tabIndex={-1}
              className="opacity-0 group-hover:opacity-100 focus-visible:opacity-100 data-[state=open]:opacity-100"
            >
              <FilePlusIcon />
            </Button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="start" onCloseAutoFocus={(e) => e.preventDefault()}>
            <DropdownMenuItem onSelect={() => void createDoc()}>
              <FileTextIcon />
              New doc
            </DropdownMenuItem>
            <DropdownMenuItem onSelect={() => { setOpen(true); setAddingFolder(true); }}>
              <FolderPlusIcon />
              New folder
            </DropdownMenuItem>
          </DropdownMenuContent>
        </DropdownMenu>
        <RowMenu label={`${workspace.name} workspace menu`} skipFocus={skipFocus}>
          <DropdownMenuItem onSelect={() => { skipFocus.current = true; setRenaming(true); }}>
            <PencilIcon />
            Rename
          </DropdownMenuItem>
          <DropdownMenuItem onSelect={() => { skipFocus.current = true; setPicking(true); }}>
            <PaletteIcon />
            Change icon
          </DropdownMenuItem>
          <DropdownMenuSeparator />
          <DropdownMenuItem onSelect={() => { skipFocus.current = true; setOpen(true); setAdding("board"); }}>
            <PlusIcon />
            New board
          </DropdownMenuItem>
          <DropdownMenuItem onSelect={() => { skipFocus.current = true; setOpen(true); setAdding("goals"); }}>
            <TargetIcon />
            New goals
          </DropdownMenuItem>
          <DropdownMenuItem onSelect={() => void createDoc()}>
            <FileTextIcon />
            New doc
          </DropdownMenuItem>
          <DropdownMenuItem onSelect={() => { skipFocus.current = true; setOpen(true); setAddingFolder(true); }}>
            <FolderPlusIcon />
            New folder
          </DropdownMenuItem>
          {/* Settings → Import, which is for admins. */}
          {canDelete ? (
            <DropdownMenuItem asChild>
              <Link href="/settings/import">
                <FileUpIcon />
                Import a board
              </Link>
            </DropdownMenuItem>
          ) : null}
          <DropdownMenuSeparator />
          <DropdownMenuItem disabled={!canStep(-1)} onSelect={() => onStep(-1)}>
            <ArrowUpIcon />
            Move up
          </DropdownMenuItem>
          <DropdownMenuItem disabled={!canStep(1)} onSelect={() => onStep(1)}>
            <ArrowDownIcon />
            Move down
          </DropdownMenuItem>
          {canDelete ? (
            <>
              <DropdownMenuSeparator />
              <DropdownMenuItem variant="destructive" onSelect={() => setConfirmingDelete(true)}>
                <Trash2Icon />
                Delete workspace
              </DropdownMenuItem>
            </>
          ) : null}
        </RowMenu>
      </div>
      {open ? (
        // Its boards, folders, docs and files start where the workspace's icon starts (NEST, sidebar-tree.tsx).
        <div className={cn("mt-0.5 space-y-0.5", NEST.workspace)}>
          <span id={hintId} className="sr-only">Drag to move it, or use its menu to move it up, down or into a folder.</span>
          <SidebarRowsProvider value={rows}>
            <DragDropProvider
              sensors={[PointerSensor]}
              onDragMove={(event) => {
                const at = landing(event.operation);
                setDrop((d) => (d?.key === at?.key && d?.zone === at?.zone ? d : at && { key: at.key, zone: at.zone }));
              }}
              onDragEnd={(event) => {
                setDrop(null);
                const at = event.canceled ? null : landing(event.operation);
                if (at) apply(at.source, planDrop(current, at.source, at.target, at.zone));
              }}
            >
              {tree.children.length ? (
                <ul aria-label={`Boards and folders in ${workspace.name}`} className="space-y-0.5">
                  <SidebarNodes nodes={tree.children} />
                </ul>
              ) : null}
            </DragDropProvider>
            {adding ? (
              adding === "goals" ? (
                <InlineInput key="goals" defaultValue="Goals" selectAll submitUnchanged ariaLabel="Goals name" onSubmit={createBoard} onCancel={() => setAdding(false)} />
              ) : (
                <InlineInput key="board" placeholder="Board name" onSubmit={createBoard} onCancel={() => setAdding(false)} />
              )
            ) : null}
            {current.boards.length === 0 && !adding ? (
              <p className="px-2 py-1 text-xs text-muted-foreground">No boards yet.</p>
            ) : null}
            {addingFolder ? (
              <InlineInput placeholder="Folder name" onSubmit={(name) => void createFolder(name)} onCancel={() => setAddingFolder(false)} />
            ) : null}
            {tree.docs.length + tree.files.length ? (
              <ul aria-label={`Docs and files in ${workspace.name}`} className="space-y-0.5">
                <DocsAndFiles docs={tree.docs} files={tree.files} />
              </ul>
            ) : null}
          </SidebarRowsProvider>
        </div>
      ) : null}
      <MoveToFolderDialog
        workspace={current}
        board={moving}
        onClose={() => setMoving(null)}
        onPick={(folderId) => {
          const board = moving;
          setMoving(null);
          if (board) apply({ kind: "board", id: board.id }, planMoveTo(current, board.id, folderId));
        }}
      />
      <DeleteWorkspaceDialog
        name={workspace.name}
        counts={countsOf(workspace)}
        open={confirmingDelete}
        onOpenChange={setConfirmingDelete}
        onConfirm={() => {
          setConfirmingDelete(false);
          void deleteWorkspace(workspace);
        }}
      />
      <DeleteFolderDialog
        tree={deletingFolder}
        onOpenChange={(o) => { if (!o) setDeletingFolder(null); }}
        onConfirm={() => {
          if (deletingFolder) void deleteFolder(deletingFolder, workspace.id);
          setDeletingFolder(null);
        }}
      />
      <DeleteBoardDialog
        name={deleting?.board.name ?? ""}
        itemCount={deleting?.items ?? null}
        open={deleting !== null}
        onOpenChange={(o) => { if (!o) setDeleting(null); }}
        onConfirm={() => {
          if (deleting) void deleteBoard(deleting.board);
          setDeleting(null);
        }}
      />
    </div>
  );
}

const PICK = "flex h-8 pointer-coarse:h-11 w-full items-center gap-2 rounded-md px-2 text-left text-sm transition-colors duration-100 hover:bg-row-hover focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring [&_svg]:size-4 [&_svg]:shrink-0";

/** The workspace's folders (indented by depth) and "Top of the workspace"; the board's current place has a check. */
function MoveToFolderDialog({ workspace, board, onClose, onPick }: {
  workspace: SidebarWorkspace; board: SidebarBoard | null; onClose(): void; onPick(folderId: string | null): void;
}) {
  const here = board ? (workspace.boards.find((b) => b.id === board.id)?.folderId ?? null) : null;
  const options = [{ id: null, name: "Top of the workspace", depth: 0 }, ...folderOptions(workspace)];
  return (
    <Dialog open={board !== null} onOpenChange={(o) => { if (!o) onClose(); }}>
      <DialogContent className="sm:max-w-sm">
        <DialogHeader>
          <DialogTitle>Move “{board?.name}”</DialogTitle>
          <DialogDescription>Pick where it goes. It lands last there.</DialogDescription>
        </DialogHeader>
        <ul aria-label="Folders" className="max-h-80 space-y-0.5 overflow-y-auto">
          {options.map((o) => (
            <li key={o.id ?? "top"}>
              <button
                type="button"
                aria-current={o.id === here ? "true" : undefined}
                className={cn(PICK, o.id === here && "font-medium")}
                style={{ paddingLeft: `${0.5 + Math.max(0, o.depth - 1) * 1}rem` }}
                onClick={() => onPick(o.id)}
              >
                <span className="min-w-0 flex-1 truncate">{o.name}</span>
                {o.id === here ? <CheckIcon aria-hidden className="text-muted-foreground" /> : null}
              </button>
            </li>
          ))}
        </ul>
      </DialogContent>
    </Dialog>
  );
}
