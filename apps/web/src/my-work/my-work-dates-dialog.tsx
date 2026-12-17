"use client";

import { ArrowDownIcon, ArrowUpIcon } from "lucide-react";
import { useEffect, useId, useState } from "react";
import { toast } from "sonner";
import { isMyWorkDateType, myWorkRank, rankChanges } from "@/columns/date/my-work-rank";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Label } from "@/components/ui/label";
import type { Column } from "@/lib/types";
import { uiCallAs } from "@/server/ui-call";
import type { MyWorkBoard } from "./board-picker";

/** Which of a board's Date and Timeline columns My Work reads, in order. Saves as the board's team. */
export function MyWorkDatesDialog({ board, open, onOpenChange, onSaved }: {
  board: MyWorkBoard; open: boolean; onOpenChange(open: boolean): void; onSaved(): void;
}) {
  const id = useId();
  const [cols, setCols] = useState<Column[] | null>(null);
  const [checked, setChecked] = useState<string[]>([]);
  const [failed, setFailed] = useState(false);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (!open) return;
    let live = true;
    setCols(null); setFailed(false);
    void uiCallAs(board.teamId, "boards.get", { boardId: board.id }).then((res) => {
      if (!live) return;
      if (!res.ok) return void setFailed(true);
      const dates = res.data.columns.filter((c) => c.scope === "item" && isMyWorkDateType(c.type)).sort((a, b) => a.position - b.position);
      setCols(dates);
      setChecked(dates.filter((c) => myWorkRank(c) !== null).sort((a, b) => myWorkRank(a)! - myWorkRank(b)! || a.position - b.position).map((c) => c.id));
    });
    return () => { live = false; };
  }, [open, board.id, board.teamId]);

  const shown = cols ? [...checked.map((cid) => cols.find((c) => c.id === cid)!), ...cols.filter((c) => !checked.includes(c.id))] : [];
  const move = (cid: string, by: -1 | 1) => setChecked((list) => {
    const at = list.indexOf(cid);
    const to = at + by;
    if (at < 0 || to < 0 || to >= list.length) return list;
    const next = [...list];
    [next[at], next[to]] = [next[to]!, next[at]!];
    return next;
  });
  const toggle = (cid: string, on: boolean) => setChecked((list) => (on ? [...list, cid] : list.filter((x) => x !== cid)));

  async function save() {
    if (!cols || busy) return;
    setBusy(true);
    for (const { columnId, rank } of rankChanges(cols, checked)) {
      const res = await uiCallAs(board.teamId, "columns.update", { columnId, settings: { myWorkDateRank: rank } });
      if (!res.ok) {
        setBusy(false);
        toast.error(res.message);
        onSaved();
        return;
      }
    }
    setBusy(false);
    onOpenChange(false);
    onSaved();
  }

  return (
    <Dialog open={open} onOpenChange={(next) => { if (!busy) onOpenChange(next); }}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>Dates for My Work</DialogTitle>
          <DialogDescription>
            {board.name}: My Work dates each item by the first checked column that has a date. This applies to everyone on the board.
          </DialogDescription>
        </DialogHeader>
        {failed ? <p role="status" className="text-sm text-muted-foreground">Couldn't load this board's columns.</p> : null}
        {cols && cols.length === 0 ? <p role="status" className="text-sm text-muted-foreground">This board has no Date or Timeline column.</p> : null}
        {cols && cols.length > 0 ? (
          <ul className="space-y-1">
            {shown.map((c) => {
              const at = checked.indexOf(c.id);
              return (
                <li key={c.id} className="flex items-center gap-2 pointer-coarse:min-h-11">
                  <Checkbox id={`${id}-${c.id}`} checked={at >= 0} disabled={busy} onCheckedChange={(v) => toggle(c.id, v === true)} />
                  <Label htmlFor={`${id}-${c.id}`} className="min-w-0 flex-1 truncate font-normal">
                    {c.title} <span className="text-muted-foreground">({c.type === "timeline" ? "Timeline, its end" : "Date"})</span>
                  </Label>
                  {at >= 0 ? (
                    <>
                      <Button type="button" size="icon-xs" variant="ghost" aria-label={`Move ${c.title} up`} disabled={busy || at === 0} onClick={() => move(c.id, -1)}><ArrowUpIcon /></Button>
                      <Button type="button" size="icon-xs" variant="ghost" aria-label={`Move ${c.title} down`} disabled={busy || at === checked.length - 1} onClick={() => move(c.id, 1)}><ArrowDownIcon /></Button>
                    </>
                  ) : null}
                </li>
              );
            })}
          </ul>
        ) : null}
        {cols && cols.length > 0 && checked.length === 0 ? (
          <p className="text-xs text-muted-foreground">Using the first Date column, then the Timeline.</p>
        ) : null}
        <DialogFooter>
          <Button type="button" variant="outline" disabled={busy} onClick={() => onOpenChange(false)}>Cancel</Button>
          <Button type="button" disabled={!cols || busy} onClick={() => void save()}>Save</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
