"use client";

import { ZapIcon } from "lucide-react";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useMemo, useState } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { displayName } from "@/columns/people/value";
import { timeAgo } from "@/lib/time";
import type { ActivityEntry } from "@/lib/types";
import { useUiCall } from "@/lib/call-context";
import { undoStack } from "@/lib/undo-stack";
import { useBoardApi } from "../board-context";
import { activityLine, canUndo } from "./activity-format";

export function Activity({ itemId }: { itemId: string }) {
  const api = useBoardApi();
  const router = useRouter();
  const { call } = useUiCall();
  const [entries, setEntries] = useState<ActivityEntry[] | null>(null);
  const names = useMemo(() => new Map(api.members.map((m) => [m.userId, displayName(m)])), [api.members]);
  const columnTitle = useCallback((id: string) => api.board.columns.find((c) => c.id === id)?.title, [api.board.columns]);

  const load = useCallback(async () => {
    const res = await call("activity.list", { targetId: itemId, limit: 50 });
    if (res.ok) setEntries(res.data.entries);
    else {
      toast.error(res.message);
      setEntries([]);
    }
  }, [itemId, call]);

  useEffect(() => {
    void load();
  }, [load]);

  async function undo(activityId: string) {
    const res = await call("activity.undo", { activityId });
    if (!res.ok) return void toast.error(res.message);
    toast.success("Change undone");
    // ⌘Z's entries were lined up with the log as it was; after an undo from here they would name the wrong change.
    undoStack.clear();
    await load();
    router.refresh(); // re-read the board so the table shows the restored values
  }

  if (entries === null) return <p className="pt-3 text-sm text-muted-foreground">Loading…</p>;
  if (entries.length === 0) return <p className="pt-3 text-sm text-muted-foreground">No activity yet.</p>;
  return (
    <ol className="space-y-3 pt-3">
      {entries.map((entry) => {
        const line = activityLine(entry, names, columnTitle);
        return (
          <li key={entry.id} className="flex items-start justify-between gap-3 text-sm">
            <div className="min-w-0">
              <p>
                {/* An automation's change: a Zap where a person would be, then the rule's name. */}
                {line.automation ? <ZapIcon aria-hidden className="mr-1 inline-block size-4 align-text-bottom text-muted-foreground" /> : null}
                <span className="font-medium">{line.actor}</span> {line.sentence}
              </p>
              <p className="text-xs text-muted-foreground">
                {line.via ? `${line.via} · ` : null}<time dateTime={entry.createdAt}>{timeAgo(entry.createdAt)}</time>
                {entry.undoneAt ? " · undone" : ""}
              </p>
            </div>
            {canUndo(entry) ? <Button size="xs" variant="outline" onClick={() => void undo(entry.id)}>Undo</Button> : null}
          </li>
        );
      })}
    </ol>
  );
}
