"use client";

import Link from "next/link";
import { useState } from "react";
import { PeopleAvatars } from "@/columns/people/avatars";
import { formatDay } from "@/columns/date/value";
import { solidLabelStyle } from "@/columns/shared/label-colors";
import type { Member, WorkspaceOverview } from "@/lib/types";

const FIRST = 8;

/** Overdue and stuck items across the workspace, the viewer's first; each row opens the item. */
export function NeedsAttention({ attention, members }: { attention: WorkspaceOverview["needsAttention"]; members: Member[] }) {
  const [all, setAll] = useState(false);
  if (attention.total === 0) return null;
  const shown = all ? attention.items : attention.items.slice(0, FIRST);
  return (
    <section className="space-y-2">
      <h2 className="text-sm font-medium text-muted-foreground">
        Needs attention <span className="tabular-nums">{attention.total}</span>
      </h2>
      <ul aria-label="Needs attention" className="divide-y rounded-lg border">
        {shown.map((i) => (
          <li key={i.id}>
            <Link href={`/boards/${i.boardId}?item=${i.id}`} className="flex items-center gap-2 px-3 py-2 hover:bg-muted/50">
              <span className="flex w-10 shrink-0">{i.assigneeIds.length ? <PeopleAvatars ids={i.assigneeIds} members={members} max={2} /> : null}</span>
              <span className="min-w-0 flex-1">
                <span className="block truncate text-sm">{i.name}</span>
                <span className="block truncate text-xs text-muted-foreground">{i.boardName}</span>
              </span>
              {i.overdue && i.date ? (
                <span className="shrink-0 text-xs font-medium tabular-nums text-destructive">{formatDay(i.date)}</span>
              ) : i.status ? (
                <span className="h-6 max-w-28 shrink-0 truncate rounded-sm px-2 text-xs font-medium leading-6" style={solidLabelStyle(i.status.color)}>
                  {i.status.name}
                </span>
              ) : null}
            </Link>
          </li>
        ))}
        {!all && attention.items.length > FIRST ? (
          <li>
            <button type="button" onClick={() => setAll(true)} className="w-full px-3 py-2 text-left text-sm text-muted-foreground hover:bg-muted/50 hover:text-foreground">
              Show all {attention.total}
            </button>
          </li>
        ) : null}
        {all && attention.total > attention.items.length ? (
          <li className="px-3 py-2 text-xs text-muted-foreground">Showing {attention.items.length} of {attention.total}</li>
        ) : null}
      </ul>
    </section>
  );
}
