"use client";

import { useEffect, useId, useState } from "react";
import { solidColor } from "@/columns/shared/label-colors";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import type { Group } from "@/lib/types";
import type { BoardOption } from "@/my-work/board-picker";
import { BoardPicker } from "@/my-work/board-picker-field";
import { uiCallAs } from "@/server/ui-call";

/**
 * Move to another board: the board (searchable, the picker New task uses) and one of its groups, the first to start.
 * The board page and My Work both open it; each makes its own items.moveToBoard calls in onMove.
 */
export function MoveToBoardDialog({ open, onOpenChange, title, boards, onMove }: {
  open: boolean; onOpenChange(open: boolean): void; title: string;
  /** Where the items can go (their team's other boards); null while they load. */
  boards: BoardOption[] | null;
  /** groupId is missing when the board's groups couldn't load: core then uses its first group. The dialog shows
   *  "Moving…" until this resolves; closing it is the caller's. */
  onMove(board: BoardOption, groupId: string | undefined): Promise<void>;
}) {
  const id = useId();
  const [boardId, setBoardId] = useState("");
  const [shape, setShape] = useState<{ boardId: string; groups: Group[] } | null>(null);
  const [failed, setFailed] = useState<string | null>(null);
  const [groupId, setGroupId] = useState("");
  const [busy, setBusy] = useState(false);
  const board = boards?.find((b) => b.id === boardId);
  const teamId = board?.teamId;
  const loaded = shape && shape.boardId === boardId ? shape : null;
  const ready = loaded !== null || failed === boardId;

  // Each move starts with no board picked, or with the only one there is.
  const only = boards?.length === 1 ? boards[0]!.id : "";
  useEffect(() => {
    if (!open) return;
    setBoardId(only);
    setBusy(false);
  }, [open, only]);

  // The picked board's groups, loaded as its team.
  useEffect(() => {
    if (!open) { setShape(null); return; }
    if (!boardId || !teamId) return;
    let live = true;
    setShape(null); setFailed(null); setGroupId("");
    void uiCallAs(teamId, "boards.get", { boardId }).then((res) => {
      if (!live) return;
      if (!res.ok) return void setFailed(boardId);
      const groups = [...res.data.groups].sort((a, b) => a.position - b.position);
      setShape({ boardId, groups });
      setGroupId(groups[0]?.id ?? "");
    });
    return () => { live = false; };
  }, [open, boardId, teamId]);

  async function submit() {
    if (!board || !ready || busy) return;
    setBusy(true);
    await onMove(board, loaded && groupId ? groupId : undefined);
    setBusy(false);
  }

  const group = loaded?.groups.find((g) => g.id === groupId);
  return (
    <Dialog open={open} onOpenChange={(next) => { if (!busy) onOpenChange(next); }}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle className="line-clamp-2 break-words">{title}</DialogTitle>
          <DialogDescription>Values carry over to columns with the same name and type. Anything else is added to the item as an update.</DialogDescription>
        </DialogHeader>
        {boards === null ? (
          <p role="status" className="text-sm text-muted-foreground">Loading boards…</p>
        ) : boards.length === 0 ? (
          <p role="status" className="text-sm text-muted-foreground">This team has no other board yet.</p>
        ) : (
          <div className="grid gap-3">
            <div className="grid gap-1.5">
              <Label id={`${id}-board`}>Board</Label>
              <BoardPicker labelId={`${id}-board`} boards={boards} value={boardId} onChange={setBoardId} disabled={busy} />
            </div>
            {loaded && loaded.groups.length > 0 ? (
              <div className="grid gap-1.5">
                <Label id={`${id}-group`}>Group</Label>
                <Select value={groupId} onValueChange={setGroupId} disabled={busy}>
                  <SelectTrigger aria-labelledby={`${id}-group`} className="w-full pointer-coarse:h-11">
                    <SelectValue>{group ? <GroupLabel color={group.color} name={group.name} /> : null}</SelectValue>
                  </SelectTrigger>
                  <SelectContent>
                    {loaded.groups.map((g) => (
                      <SelectItem key={g.id} value={g.id} className="pointer-coarse:min-h-11"><GroupLabel color={g.color} name={g.name} /></SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
            ) : null}
            {failed === boardId && board ? (
              <p role="status" className="text-sm text-muted-foreground">Couldn't load this board's groups. Move uses its first group.</p>
            ) : null}
          </div>
        )}
        <DialogFooter>
          <Button type="button" variant="outline" className="pointer-coarse:h-11" disabled={busy} onClick={() => onOpenChange(false)}>Cancel</Button>
          <Button type="button" className="pointer-coarse:h-11" disabled={!board || !ready || busy} onClick={() => void submit()}>{busy ? "Moving…" : "Move"}</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

function GroupLabel({ color, name }: { color: string; name: string }) {
  return (
    <span className="flex min-w-0 items-center gap-1.5">
      <span aria-hidden className="size-3 shrink-0 rounded-sm" style={{ backgroundColor: solidColor(color) }} />
      <span className="truncate">{name}</span>
    </span>
  );
}
