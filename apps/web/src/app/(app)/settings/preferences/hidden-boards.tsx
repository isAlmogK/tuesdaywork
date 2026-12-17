"use client";

import { useState } from "react";
import { useHideFromMyWork } from "@/components/hide-from-my-work";
import { Button } from "@/components/ui/button";
import { uiCall } from "@/server/ui-call";

/** The boards hidden from your own My Work (from a board's menu), each with Show. */
export function HiddenBoards({ boards }: { boards: { id: string; name: string }[] }) {
  const setHidden = useHideFromMyWork(uiCall);
  const [busy, setBusy] = useState<string | null>(null);
  async function show(id: string) {
    setBusy(id);
    await setHidden(id, false);
    setBusy(null);
  }
  return (
    <div className="space-y-1 text-sm">
      <h3 className="font-medium">Hidden from My Work</h3>
      {boards.length === 0 ? (
        <p className="text-muted-foreground">No boards hidden.</p>
      ) : (
        <ul aria-label="Boards hidden from My Work" className="max-w-sm divide-y rounded-md border">
          {boards.map((b) => (
            <li key={b.id} className="flex items-center gap-2 py-1 pr-1 pl-3">
              <span className="min-w-0 flex-1 truncate" title={b.name}>{b.name}</span>
              <Button size="sm" variant="ghost" aria-label={`Show ${b.name} in my My Work`} disabled={busy === b.id} onClick={() => void show(b.id)}>
                Show
              </Button>
            </li>
          ))}
        </ul>
      )}
      <span className="block text-muted-foreground">Their items stay out of your My Work. Teammates still see them. Hide a board from its menu or from Boards in My Work.</span>
    </div>
  );
}
