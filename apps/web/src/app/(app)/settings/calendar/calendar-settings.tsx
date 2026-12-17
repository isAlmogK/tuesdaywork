"use client";

import type { ActionOutput } from "@tuesday/core";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { toast } from "sonner";
import {
  AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription,
  AlertDialogFooter, AlertDialogHeader, AlertDialogTitle, AlertDialogTrigger,
} from "@/components/ui/alert-dialog";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { timeAgo } from "@/lib/time";
import { uiCall } from "@/server/ui-call";

type Status = ActionOutput<"calendar.status">;

export function CalendarSettings({ status }: { status: Status }) {
  const router = useRouter();
  const [picked, setPicked] = useState(() => new Set(status.calendars.filter((c) => c.picked).map((c) => c.id)));
  const [busy, setBusy] = useState(false);

  async function toggle(id: string, on: boolean) {
    const before = picked;
    const next = new Set(before);
    if (on) next.add(id);
    else next.delete(id);
    setPicked(next);
    const res = await uiCall("calendar.setCalendars", { calendarIds: [...next] });
    if (!res.ok) {
      setPicked(before);
      return void toast.error(res.message);
    }
    toast.success("Saved");
  }

  async function disconnect() {
    setBusy(true);
    const res = await uiCall("calendar.disconnect", {});
    setBusy(false);
    if (!res.ok) return void toast.error(res.message);
    router.refresh();
  }

  return (
    <div className="space-y-6">
      <p className="text-sm">Connected as {status.email ?? "your Google account"}</p>

      {status.needsReconnect ? (
        <div className="flex flex-wrap items-center justify-between gap-2 rounded-md border p-3">
          <p className="text-sm">Google stopped accepting Tuesday's access.</p>
          <Button asChild variant="outline" className="pointer-coarse:h-11">
            {/* Keep the write access board syncs need. */}
            <a href={status.canWrite ? "/api/calendar/connect?write=1" : "/api/calendar/connect"}>Reconnect Google Calendar</a>
          </Button>
        </div>
      ) : null}

      {status.calendars.length > 0 ? (
        <fieldset className="space-y-2">
          <legend className="text-sm font-semibold">Calendars in My Work</legend>
          <ul className="space-y-1">
            {status.calendars.map((c) => (
              <li key={c.id}>
                <label className="flex min-h-8 items-center gap-2 text-sm pointer-coarse:min-h-11">
                  <Checkbox checked={picked.has(c.id)} onCheckedChange={(v) => void toggle(c.id, v === true)} />
                  <span>{c.name}</span>
                  {c.primary ? <span className="text-xs text-muted-foreground">Primary</span> : null}
                </label>
              </li>
            ))}
          </ul>
        </fieldset>
      ) : null}

      <div className="space-y-2">
        <h3 className="text-sm font-semibold">Board syncs you own</h3>
        {status.syncs.length === 0 ? (
          <p className="text-sm text-muted-foreground">No board syncs yet. Turn one on from a board's Calendar view.</p>
        ) : (
          <ul className="divide-y rounded-md border">
            {status.syncs.map((s) => (
              <li key={s.id} className="flex flex-wrap items-center gap-x-3 gap-y-1 px-3 py-2 text-sm">
                <Link href={`/boards/${s.boardId}`} className="font-medium text-primary hover:underline">{s.boardName}</Link>
                <span className="text-muted-foreground">{s.columnTitle ?? "Column removed"}</span>
                <span className="text-muted-foreground">{s.calendarName}</span>
                <span className="ml-auto text-xs text-muted-foreground tabular-nums">
                  {s.status === "paused" ? "Paused" : s.lastSyncedAt ? `Syncing · ${timeAgo(s.lastSyncedAt)}` : "Syncing"}
                </span>
              </li>
            ))}
          </ul>
        )}
      </div>

      <AlertDialog>
        <AlertDialogTrigger asChild>
          <Button variant="outline" disabled={busy} className="pointer-coarse:h-11">{busy ? "Disconnecting…" : "Disconnect"}</Button>
        </AlertDialogTrigger>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Disconnect Google Calendar?</AlertDialogTitle>
            <AlertDialogDescription>Your events leave My Work, and board syncs you own pause.</AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancel</AlertDialogCancel>
            <AlertDialogAction variant="destructive" onClick={() => void disconnect()}>Disconnect</AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}
