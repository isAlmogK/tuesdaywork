"use client";

import { useDraggable, useDroppable } from "@dnd-kit/react";
import {
  ArrowDownIcon, ArrowUpIcon, ChevronDownIcon, ChevronRightIcon, CopyIcon, EyeIcon, EyeOffIcon, FileTextIcon, FolderInputIcon,
  Link2Icon, MoreHorizontalIcon, PaletteIcon, PaperclipIcon, PencilIcon, Trash2Icon,
} from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { createContext, useContext, useRef, useState, type ReactNode, type RefObject } from "react";
import { toast } from "sonner";
import { AppearancePicker } from "@/components/appearance/appearance-picker";
import { useAppearance } from "@/components/appearance/use-appearance";
import { hideFromMyWorkLabel } from "@/components/hide-from-my-work";
import { InlineInput } from "@/components/inline-edit";
import { copyLink, useDuplicateBoard } from "@/components/menu-actions";
import { Button } from "@/components/ui/button";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import {
  DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { FileLink } from "@/files/file-link";
import type { SidebarBoard, SidebarDoc, SidebarFile } from "@/lib/types";
import { cn } from "@/lib/utils";
import { uiCall } from "@/server/ui-call";
import type { DropZone, EntryRef, FolderNode, SidebarNode } from "./sidebar-order";

const ROW = "flex h-8 pointer-coarse:h-11 min-w-0 flex-1 items-center gap-1.5 rounded-md px-2 text-sm transition-colors duration-100 hover:bg-sidebar-active hover:text-foreground [&_svg]:size-4 [&_svg]:shrink-0 [&_svg]:text-muted-foreground";
const ACTIVE = "bg-sidebar-active font-medium text-foreground";
// Docs and files line up with boards: the icon where a board's square sits (the row's start and a 20px box) and the
// name where a board's name starts (the square, gap-1 and the link's px-2).
const LEAF = "gap-3 pl-0";
const LEAF_ICON = "flex size-5 shrink-0 items-center justify-center";
// Hidden until the row is hovered or focused; always shown on touch screens, where the menu is the way to move.
const QUIET = "opacity-0 group-hover/row:opacity-100 focus-visible:opacity-100 data-[state=open]:opacity-100 pointer-coarse:size-11 pointer-coarse:opacity-100";
// One level in: a guide line under the parent's chevron (12px in, the middle of its 24px button), and the children
// start where the parent's icon starts, so a child folder's chevron, or a board's, doc's or file's icon, sits under it.
export const NEST = {
  /** The workspace header: chevron, gap-1, then its icon, 28px in. */
  workspace: "ml-3 border-l border-border pl-[15px]",
  /** A folder row: chevron, then its icon, 24px in. */
  folder: "ml-3 border-l border-border pl-[11px]",
};
// A 2px focus-colour bar on the edge where the row will land, or a ring when it goes inside a folder.
export const DROP: Record<DropZone, string> = {
  before: "before:pointer-events-none before:absolute before:inset-x-1 before:-top-px before:h-0.5 before:rounded-full before:bg-cell-focus",
  after: "after:pointer-events-none after:absolute after:inset-x-1 after:-bottom-px after:h-0.5 after:rounded-full after:bg-cell-focus",
  inside: "ring-2 ring-cell-focus",
};

export interface SidebarRowsApi {
  pathname: string;
  /** The row a drag would land on, and where. */
  drop: { key: string; zone: DropZone } | null;
  /** A hidden sentence that tells screen readers how to move rows without dragging. */
  hintId: string;
  isOpen(folderId: string): boolean;
  toggle(folderId: string): void;
  canStep(ref: EntryRef, dir: -1 | 1): boolean;
  step(ref: EntryRef, dir: -1 | 1): void;
  moveBoard(board: SidebarBoard): void;
  deleteBoard(board: SidebarBoard): void;
  deleteFolder(node: FolderNode): void;
  isHiddenFromMyWork(boardId: string): boolean;
  setHiddenFromMyWork(boardId: string, hidden: boolean): void;
  renameBoard(boardId: string, name: string): void;
}

const RowsContext = createContext<SidebarRowsApi | null>(null);
export const SidebarRowsProvider = RowsContext.Provider;
function useRows(): SidebarRowsApi {
  const api = useContext(RowsContext);
  if (!api) throw new Error("useRows outside SidebarRowsProvider");
  return api;
}

export const entryKey = (ref: EntryRef) => `${ref.kind}:${ref.id}`;
/** The entry a drag id (from `entryKey`) names. */
export function parseEntryKey(key: unknown): EntryRef | null {
  const [kind, id] = String(key).split(":");
  return (kind === "folder" || kind === "board") && id ? { kind, id } : null;
}

/** The row is where things land; its link is what you pick up (a link inside a dragged element would block it). */
function useRowDnd(ref: EntryRef) {
  const rows = useRows();
  const key = entryKey(ref);
  const { ref: dropRef } = useDroppable({ id: key });
  const { ref: dragRef, isDragging } = useDraggable({ id: key });
  const zone = rows.drop?.key === key ? rows.drop.zone : null;
  return { dropRef, dragRef, isDragging, zone };
}

function StepItems({ entry }: { entry: EntryRef }) {
  const rows = useRows();
  return (
    <>
      <DropdownMenuItem disabled={!rows.canStep(entry, -1)} onSelect={() => rows.step(entry, -1)}>
        <ArrowUpIcon />
        Move up
      </DropdownMenuItem>
      <DropdownMenuItem disabled={!rows.canStep(entry, 1)} onSelect={() => rows.step(entry, 1)}>
        <ArrowDownIcon />
        Move down
      </DropdownMenuItem>
    </>
  );
}

/** A row's ⋯ menu. Set skipFocus before an item opens something that takes focus (an inline rename, the icon picker),
 *  so the menu doesn't pull focus back to its button as it closes, which would end the rename or close the picker. */
export function RowMenu({ label, skipFocus, children }: { label: string; skipFocus?: RefObject<boolean>; children: ReactNode }) {
  return (
    <DropdownMenu modal={false}>
      <Tooltip>
        <TooltipTrigger asChild>
          <DropdownMenuTrigger asChild>
            <Button size="icon-xs" variant="ghost" aria-label={label} className={QUIET}>
              <MoreHorizontalIcon />
            </Button>
          </DropdownMenuTrigger>
        </TooltipTrigger>
        <TooltipContent>{label}</TooltipContent>
      </Tooltip>
      <DropdownMenuContent
        align="start"
        onCloseAutoFocus={(e) => {
          if (skipFocus?.current) {
            e.preventDefault();
            skipFocus.current = false;
          }
        }}
      >
        {children}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

// A link can't contain an input, so renaming swaps the link for an inline input.
function BoardRow({ board }: { board: SidebarBoard }) {
  const rows = useRows();
  const router = useRouter();
  const entry: EntryRef = { kind: "board", id: board.id };
  const { dropRef, dragRef, isDragging, zone } = useRowDnd(entry);
  const [editing, setEditing] = useState(false);
  const [picking, setPicking] = useState(false);
  const skipFocus = useRef(false);
  const duplicate = useDuplicateBoard();
  const [look, change] = useAppearance(board, async (patch) => {
    const res = await uiCall("boards.update", { boardId: board.id, ...patch });
    if (!res.ok) toast.error(res.message);
    else router.refresh(); // the board header shows the same square
    return res.ok;
  });
  const href = `/boards/${board.id}`;
  const active = rows.pathname === href;
  const hidden = rows.isHiddenFromMyWork(board.id);
  return (
    <li>
      <div ref={dropRef} className={cn("group/row relative flex items-center gap-1 rounded-md", zone && DROP[zone])}>
        <AppearancePicker name={board.name} icon={look.icon} color={look.color} onChange={change} open={picking} onOpenChange={setPicking} tabIndex={-1} />
        {editing ? (
          <InlineInput
            defaultValue={board.name}
            ariaLabel="Board name"
            onSubmit={(name) => {
              setEditing(false);
              rows.renameBoard(board.id, name);
            }}
            onCancel={() => setEditing(false)}
          />
        ) : (
          <Link
            ref={dragRef}
            href={href}
            role="link"
            aria-describedby={rows.hintId}
            aria-current={active ? "page" : undefined}
            title={`${board.name} (double-click to rename)`}
            draggable={false}
            onDoubleClick={(e) => {
              e.preventDefault();
              setEditing(true);
            }}
            className={cn(ROW, active && ACTIVE, isDragging && "opacity-60")}
          >
            <span className="truncate">{board.name}</span>
          </Link>
        )}
        <RowMenu label={`${board.name} board menu`} skipFocus={skipFocus}>
          <DropdownMenuItem onSelect={() => { skipFocus.current = true; setEditing(true); }}>
            <PencilIcon />
            Rename
          </DropdownMenuItem>
          <DropdownMenuItem onSelect={() => { skipFocus.current = true; setPicking(true); }}>
            <PaletteIcon />
            Change icon
          </DropdownMenuItem>
          <DropdownMenuItem onSelect={() => void duplicate(board.id)}>
            <CopyIcon />
            Duplicate
          </DropdownMenuItem>
          <DropdownMenuItem onSelect={() => void copyLink(href)}>
            <Link2Icon />
            Copy link
          </DropdownMenuItem>
          <DropdownMenuSeparator />
          <DropdownMenuItem onSelect={() => rows.moveBoard(board)}>
            <FolderInputIcon />
            Move to folder…
          </DropdownMenuItem>
          <StepItems entry={entry} />
          <DropdownMenuItem onSelect={() => rows.setHiddenFromMyWork(board.id, !hidden)}>
            {hidden ? <EyeIcon /> : <EyeOffIcon />}
            {hideFromMyWorkLabel(hidden)}
          </DropdownMenuItem>
          <DropdownMenuSeparator />
          <DropdownMenuItem variant="destructive" onSelect={() => rows.deleteBoard(board)}>
            <Trash2Icon />
            Delete board
          </DropdownMenuItem>
        </RowMenu>
      </div>
    </li>
  );
}

function FolderRow({ node }: { node: FolderNode }) {
  const rows = useRows();
  const router = useRouter();
  const { folder } = node;
  const [editing, setEditing] = useState(false);
  const [picking, setPicking] = useState(false);
  const skipFocus = useRef(false);
  const [look, change] = useAppearance(folder, async (patch) => {
    const res = await uiCall("folders.update", { folderId: folder.id, ...patch });
    if (!res.ok) toast.error(res.message);
    else router.refresh(); // the folder page's header shows the same icon
    return res.ok;
  });
  const entry: EntryRef = { kind: "folder", id: folder.id };
  const { dropRef, dragRef, isDragging, zone } = useRowDnd(entry);
  const href = `/folders/${folder.id}`;
  const open = rows.isOpen(folder.id);
  const empty = node.children.length + node.docs.length + node.files.length === 0;

  async function rename(name: string) {
    const res = await uiCall("folders.update", { folderId: folder.id, name });
    if (!res.ok) toast.error(res.message);
    router.refresh();
  }

  return (
    <li>
      <div ref={dropRef} className={cn("group/row relative flex items-center rounded-md", zone && DROP[zone])}>
        <Button size="icon-xs" variant="ghost" disabled={empty} aria-label={`Toggle ${folder.name}`} aria-expanded={open && !empty} onClick={() => rows.toggle(folder.id)}>
          {open && !empty ? <ChevronDownIcon /> : <ChevronRightIcon />}
        </Button>
        <AppearancePicker name={folder.name} icon={look.icon} color={look.color} onChange={change} open={picking} onOpenChange={setPicking} tabIndex={-1} />
        {editing ? (
          <InlineInput
            defaultValue={folder.name}
            ariaLabel="Folder name"
            onSubmit={(name) => {
              setEditing(false);
              void rename(name);
            }}
            onCancel={() => setEditing(false)}
          />
        ) : (
          <Link
            ref={dragRef}
            href={href}
            role="link"
            aria-describedby={rows.hintId}
            aria-current={rows.pathname === href ? "page" : undefined}
            title={folder.name}
            draggable={false}
            className={cn(ROW, rows.pathname === href && ACTIVE, isDragging && "opacity-60")}
          >
            <span className="truncate">{folder.name}</span>
          </Link>
        )}
        <RowMenu label={`${folder.name} folder menu`} skipFocus={skipFocus}>
          <DropdownMenuItem onSelect={() => { skipFocus.current = true; setEditing(true); }}>
            <PencilIcon />
            Rename
          </DropdownMenuItem>
          <DropdownMenuItem onSelect={() => { skipFocus.current = true; setPicking(true); }}>
            <PaletteIcon />
            Change icon
          </DropdownMenuItem>
          <DropdownMenuItem onSelect={() => void copyLink(href)}>
            <Link2Icon />
            Copy link
          </DropdownMenuItem>
          <DropdownMenuSeparator />
          <StepItems entry={entry} />
          <DropdownMenuSeparator />
          <DropdownMenuItem variant="destructive" onSelect={() => rows.deleteFolder(node)}>
            <Trash2Icon />
            Delete folder
          </DropdownMenuItem>
        </RowMenu>
      </div>
      {open && !empty ? (
        // One level in (NEST): its boards, folders, docs and files start where the folder's icon starts.
        <ul className={cn("mt-0.5 space-y-0.5", NEST.folder)}>
          <SidebarNodes nodes={node.children} />
          <DocsAndFiles docs={node.docs} files={node.files} />
        </ul>
      ) : null}
    </li>
  );
}

/** Folders and boards in their shared order; a folder holds its own, then its docs and files. */
export function SidebarNodes({ nodes }: { nodes: SidebarNode[] }) {
  return nodes.map((n) => (n.kind === "folder"
    ? <FolderRow key={`f:${n.folder.id}`} node={n} />
    : <BoardRow key={`b:${n.board.id}`} board={n.board} />));
}

export function DocsAndFiles({ docs, files }: { docs: SidebarDoc[]; files: SidebarFile[] }) {
  const { pathname } = useRows();
  return (
    <>
      {docs.map((d) => {
        const href = `/docs/${d.id}`;
        return (
          <li key={d.id}>
            <Link href={href} title={d.title} aria-current={pathname === href ? "page" : undefined} className={cn(ROW, LEAF, pathname === href && ACTIVE)}>
              <span className={LEAF_ICON}><FileTextIcon /></span>
              <span className="truncate">{d.title}</span>
            </Link>
          </li>
        );
      })}
      {files.map((f) => (
        <li key={f.id}>
          <FileLink fileId={f.id} title={f.name} className={cn(ROW, LEAF)}>
            <span className={LEAF_ICON}><PaperclipIcon /></span>
            <span className="truncate">{f.name}</span>
          </FileLink>
        </li>
      ))}
    </>
  );
}
