"use client";

import { useRouter } from "next/navigation";
import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { toast } from "sonner";
import { BoardProvider } from "@/board/board-context";
import { ItemPanel } from "@/board/panel/item-panel";
import { closeItem, useBoardUrl } from "@/board/url-actions";
import { useBoard, type BoardData } from "@/board/use-board";
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle } from "@/components/ui/sheet";
import { CallProvider, type UiCaller } from "@/lib/call-context";
import { openOnBoard } from "@/lib/open-on-board";
import type { BoardDetail, DocSummary, FileInfo, Item, Member } from "@/lib/types";
import { uiCall, uiCallAs } from "@/server/ui-call";
import { sheetBoard } from "./sheet-board";

interface SheetItem { boardId: string; teamId: string; teamName: string }
interface Loaded { board: BoardDetail; items: Item[]; files: FileInfo[]; docs: DocSummary[]; teamId: string; teamName: string }

/**
 * The board's item panel away from the board (My Work, Inbox): loads the open item's board as the item's team and edits
 * it in place. The panel's board name goes to the item on its board. `missing` is the toast for an item the page can't
 * open (not in its list, deleted, or moved out of reach).
 */
export function ItemSheet({ itemFor, activeTeamId, membersByTeam, me, onChanged, missing = "That item isn't in My Work", actions }: {
  itemFor(itemId: string): SheetItem | undefined; activeTeamId: string; membersByTeam: Record<string, Member[]>; me: string; onChanged(): void;
  missing?: string;
  /** More buttons for the panel's header (My Work's Snooze). */
  actions?(itemId: string): ReactNode;
}) {
  const { item: itemId } = useBoardUrl();
  // Read by the load below, which runs per board, not per item.
  const openId = useRef(itemId);
  useEffect(() => { openId.current = itemId; }, [itemId]);
  const [loaded, setLoaded] = useState<Loaded | null>(null);
  const need = sheetBoard(itemId, (id) => itemFor(id)?.boardId, loaded?.board.id);
  // "load" means the item is in My Work (a loaded board would be "ready"), so it has a team.
  const target = need.kind === "load" && itemId ? itemFor(itemId) : undefined;
  const loadId = target?.boardId ?? null;
  const loadTeamId = target?.teamId ?? null;
  const loadTeamName = target?.teamName ?? "";

  useEffect(() => {
    if (need.kind === "missing") {
      toast.error(missing);
      closeItem();
    }
  }, [need.kind, itemId, missing]);

  useEffect(() => {
    if (!loadId || !loadTeamId) return;
    let live = true;
    void Promise.all([
      uiCallAs(loadTeamId, "boards.get", { boardId: loadId }),
      uiCallAs(loadTeamId, "items.list", { boardId: loadId, includeSubitems: true }),
      uiCallAs(loadTeamId, "files.list", { boardId: loadId }),
      uiCallAs(loadTeamId, "docs.list", { boardId: loadId }),
    ]).then(([board, items, files, docs]) => {
      if (!live) return;
      // The list can be older than the board: the item may have been deleted or moved since.
      const gone = (board.ok && items.ok && !items.data.items.some((i) => i.id === openId.current))
        || (!board.ok && board.code === "not_found") || (!items.ok && items.code === "not_found");
      if (!gone && board.ok && items.ok && files.ok && docs.ok) {
        return setLoaded({
          board: board.data, items: items.data.items, files: files.data.files, docs: docs.data.docs, teamId: loadTeamId, teamName: loadTeamName,
        });
      }
      toast.error(gone ? missing : !board.ok ? board.message : !items.ok ? items.message : !files.ok ? files.message : !docs.ok ? docs.message : "");
      closeItem();
    });
    return () => { live = false; };
  }, [loadId, loadTeamId, loadTeamName, missing]);

  // Closing drops the board and reloads My Work: statuses, dates or names may have changed.
  const wasOpen = useRef(false);
  useEffect(() => {
    if (itemId) { wasOpen.current = true; return; }
    if (!wasOpen.current) return;
    wasOpen.current = false;
    setLoaded(null);
    onChanged();
  }, [itemId, onChanged]);

  if (need.kind === "ready" && loaded) {
    const { teamId, teamName, ...board } = loaded;
    return (
      <LoadedPanel key={board.board.id} teamId={teamId} teamName={teamName} activeTeamId={activeTeamId} actions={actions}
        initial={{ ...board, members: membersByTeam[teamId] ?? [], me }} />
    );
  }
  if (need.kind !== "load") return null;
  return (
    <Sheet open onOpenChange={(open) => { if (!open) closeItem(); }}>
      <SheetContent side="right" className="w-full gap-0 p-0 sm:max-w-xl">
        <SheetHeader className="p-4">
          <SheetTitle className="sr-only">Item</SheetTitle>
          <SheetDescription className="text-sm text-muted-foreground">Loading…</SheetDescription>
        </SheetHeader>
      </SheetContent>
    </Sheet>
  );
}

/** Another team's item: every board call the panel makes runs as that team. */
function LoadedPanel({ initial, teamId, teamName, activeTeamId, actions }: {
  initial: BoardData; teamId: string; teamName: string; activeTeamId: string; actions?(itemId: string): ReactNode;
}) {
  const other = teamId !== activeTeamId;
  const call = useMemo(() => (other ? ((name, input) => uiCallAs(teamId, name, input)) as UiCaller : uiCall), [other, teamId]);
  const router = useRouter();
  const { item: itemId } = useBoardUrl();
  const boardId = initial.board.id;
  const onOpenBoard = itemId ? () => void openOnBoard({ boardId, itemId, teamId, teamName }, activeTeamId, router.push) : undefined;
  return <CallProvider call={call} otherTeam={other ? teamName : null}><Panel initial={initial} onOpenBoard={onOpenBoard} actions={actions} /></CallProvider>;
}

function Panel({ initial, onOpenBoard, actions }: { initial: BoardData; onOpenBoard?: () => void; actions?(itemId: string): ReactNode }) {
  const api = useBoard(initial);
  return <BoardProvider value={api}><ItemPanel onOpenBoard={onOpenBoard} actions={actions} /></BoardProvider>;
}
