"use client";

import { CalendarSyncIcon } from "lucide-react";
import { useCallback, useEffect, useId, useState } from "react";
import { toast } from "sonner";
import {
  AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription,
  AlertDialogFooter, AlertDialogHeader, AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import { uiCall } from "@/server/ui-call";
import {
  type BoardSync, type CalendarStatus, canTurnOn, connectHref, defaultCalendar, defaultColumn, enableInput, NEW_CALENDAR,
  openColumns, removeTitle, syncControl, syncLabel, type SyncColumn,
} from "./google-sync-state";

interface SyncData { status: CalendarStatus | null; syncs: BoardSync[] | null }

// A failed read leaves the control out rather than showing a state it can't vouch for.
async function fetchSyncData(boardId: string): Promise<SyncData> {
  const [s, g] = await Promise.all([uiCall("calendar.status", {}), uiCall("calendarSync.get", { boardId })]);
  return { status: s.ok ? s.data : null, syncs: g.ok ? g.data.syncs : null };
}

/**
 * "Sync to Google Calendar" in the Calendar header: the shown column's sync status, and a
 * dialog to turn a sync on or off. Nothing shows when the server has no Google keys. `compact` (phones) shows only the
 * icon, with a tooltip and the same accessible name; from `md` the label shows and a long status ends in an ellipsis.
 */
export function GoogleSync({ boardId, columns, currentColumnId, me, compact = false }: {
  boardId: string; columns: SyncColumn[]; currentColumnId: string | null; me: string; compact?: boolean;
}) {
  const [data, setData] = useState<SyncData | null>(null);
  const [open, setOpen] = useState(false);
  const load = useCallback(async () => setData(await fetchSyncData(boardId)), [boardId]);

  useEffect(() => {
    let live = true;
    void fetchSyncData(boardId).then((next) => { if (live) setData(next); });
    return () => { live = false; };
  }, [boardId]);

  const status = data?.status;
  const syncs = data?.syncs;
  if (!status?.available || !syncs) return null;
  const control = syncControl({ syncs, currentColumnId, me, boardId });

  const content = (
    <>
      <CalendarSyncIcon />
      {compact ? null : <span className="min-w-0 truncate">{control.label}</span>}
    </>
  );
  const props = {
    size: compact ? "icon-sm" : "sm",
    variant: "ghost",
    "aria-label": control.label,
    className: compact ? "pointer-coarse:size-11" : "min-w-0 max-w-80 shrink pointer-coarse:h-11",
  } as const;
  const button = control.kind === "paused" && control.href
    ? <Button asChild {...props}><a href={control.href}>{content}</a></Button>
    : <Button {...props} aria-haspopup="dialog" onClick={() => setOpen(true)}>{content}</Button>;

  return (
    <>
      {/* The icon alone, or a status long enough to be cut off: the tooltip gives the whole label. */}
      {compact || control.kind !== "off" ? (
        <Tooltip>
          <TooltipTrigger asChild>{button}</TooltipTrigger>
          <TooltipContent>{control.label}</TooltipContent>
        </Tooltip>
      ) : button}
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>Sync to Google Calendar</DialogTitle>
            <DialogDescription className="sr-only">Add this board's dated items to a Google calendar, or turn a sync off.</DialogDescription>
          </DialogHeader>
          {syncs.length > 0 ? <SyncList syncs={syncs} me={me} boardId={boardId} currentColumnId={currentColumnId} onChanged={load} /> : null}
          {control.kind === "off" ? (
            canTurnOn(status)
              ? <TurnOn boardId={boardId} columns={columns} syncs={syncs} currentColumnId={currentColumnId} status={status}
                  onDone={() => { setOpen(false); void load(); }} />
              : <ConnectStep href={connectHref(boardId, currentColumnId)} />
          ) : null}
        </DialogContent>
      </Dialog>
    </>
  );
}

function ConnectStep({ href }: { href: string }) {
  return (
    <>
      <p>Tuesday adds an event to Google Calendar for each item with a date in this column. Google asks you to allow it.</p>
      <DialogFooter>
        <Button asChild className="pointer-coarse:h-11"><a href={href}>Continue with Google</a></Button>
      </DialogFooter>
    </>
  );
}

function TurnOn({ boardId, columns, syncs, currentColumnId, status, onDone }: {
  boardId: string; columns: SyncColumn[]; syncs: BoardSync[]; currentColumnId: string | null; status: CalendarStatus; onDone(): void;
}) {
  const id = useId();
  const free = openColumns(columns, syncs);
  const writable = status.calendars.filter((c) => c.canWrite);
  const [columnId, setColumnId] = useState(() => defaultColumn(columns, syncs, currentColumnId) ?? "");
  const [calendar, setCalendar] = useState(() => defaultCalendar(status));
  const [busy, setBusy] = useState(false);

  async function turnOn() {
    if (!columnId || busy) return;
    setBusy(true);
    const res = await uiCall("calendarSync.enable", enableInput(boardId, columnId, calendar));
    setBusy(false);
    if (!res.ok) return void toast.error(res.message);
    toast.success("Syncing to Google Calendar");
    onDone();
  }

  return (
    <>
      <div className="space-y-4">
        <div className="space-y-1.5">
          <Label id={`${id}-column`}>Column</Label>
          <Select value={columnId} onValueChange={setColumnId} disabled={busy}>
            <SelectTrigger aria-labelledby={`${id}-column`} className="pointer-coarse:h-11"><SelectValue /></SelectTrigger>
            <SelectContent>
              {free.map((c) => <SelectItem key={c.id} value={c.id} className="pointer-coarse:min-h-11">{c.title}</SelectItem>)}
            </SelectContent>
          </Select>
        </div>
        <div className="space-y-1.5">
          <Label id={`${id}-calendar`}>Calendar</Label>
          <Select value={calendar} onValueChange={setCalendar} disabled={busy}>
            <SelectTrigger aria-labelledby={`${id}-calendar`} className="pointer-coarse:h-11"><SelectValue /></SelectTrigger>
            <SelectContent>
              {writable.map((c) => <SelectItem key={c.id} value={c.id} className="pointer-coarse:min-h-11">{c.name}</SelectItem>)}
              <SelectItem value={NEW_CALENDAR} className="pointer-coarse:min-h-11">New calendar named after the board</SelectItem>
            </SelectContent>
          </Select>
        </div>
      </div>
      <DialogFooter>
        <Button disabled={!columnId || busy} className="pointer-coarse:h-11" onClick={() => void turnOn()}>
          {busy ? "Turning on…" : "Turn on sync"}
        </Button>
      </DialogFooter>
    </>
  );
}

/** The board's syncs (the shown column's first), each with its status and Turn off sync. */
function SyncList({ syncs, me, boardId, currentColumnId, onChanged }: {
  syncs: BoardSync[]; me: string; boardId: string; currentColumnId: string | null; onChanged(): Promise<void>;
}) {
  const ordered = [...syncs].sort((a, b) => Number(b.columnId === currentColumnId) - Number(a.columnId === currentColumnId));
  return (
    <ul className="divide-y rounded-md border">
      {ordered.map((s) => (
        <li key={s.id} className="space-y-2 px-3 py-2">
          <div className="space-y-0.5">
            <p className="font-medium">{s.columnTitle ?? "Column removed"}</p>
            <p className="text-xs text-muted-foreground tabular-nums">{syncLabel(s)}</p>
            {s.status === "paused" && s.lastError ? <p className="text-xs text-muted-foreground">{s.lastError}</p> : null}
          </div>
          <div className="flex flex-wrap gap-2">
            {s.status === "paused" && s.ownerUserId === me ? (
              <Button asChild size="sm" variant="outline" className="pointer-coarse:h-11">
                <a href={connectHref(boardId, s.columnId)}>Reconnect Google Calendar</a>
              </Button>
            ) : null}
            <TurnOff sync={s} onChanged={onChanged} />
          </div>
        </li>
      ))}
    </ul>
  );
}

function TurnOff({ sync, onChanged }: { sync: BoardSync; onChanged(): Promise<void> }) {
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);

  async function disable(removeEvents: boolean) {
    setBusy(true);
    const res = await uiCall("calendarSync.disable", { syncId: sync.id, removeEvents });
    if (!res.ok) {
      setBusy(false);
      return void toast.error(res.message);
    }
    setOpen(false);
    await onChanged();
    setBusy(false);
  }

  return (
    <>
      <Button size="sm" variant="outline" disabled={busy} className="pointer-coarse:h-11"
        // With no events written there is nothing to keep or remove.
        onClick={() => (sync.eventCount > 0 ? setOpen(true) : void disable(false))}>
        {busy ? "Turning off…" : "Turn off sync"}
      </Button>
      <AlertDialog open={open} onOpenChange={(next) => { if (!busy) setOpen(next); }}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>{removeTitle(sync.eventCount)}</AlertDialogTitle>
            <AlertDialogDescription>Sync stops either way. Kept events stay in '{sync.calendarName}' and no longer update.</AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel disabled={busy}>Cancel</AlertDialogCancel>
            <AlertDialogAction variant="outline" disabled={busy}
              onClick={(e) => { e.preventDefault(); void disable(false); }}>Keep them</AlertDialogAction>
            <AlertDialogAction variant="destructive" disabled={busy}
              onClick={(e) => { e.preventDefault(); void disable(true); }}>Remove events</AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </>
  );
}
