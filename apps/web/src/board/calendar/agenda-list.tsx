"use client";

import { useMemo, type ReactNode } from "react";
import { dateSettings, formatTimeline } from "@/columns/date/value";
import { formatMonth } from "@/lib/days";
import type { Column, Item } from "@/lib/types";
import { cn } from "@/lib/utils";
import { useBoardApi } from "../board-context";
import { GroupBar } from "../table/group-bar";
import { openItem } from "../url-actions";
import { agendaDays, formatDayName } from "./agenda";
import { groupColor, useOverdue } from "./month-grid";
import type { CalendarEntry } from "./place";

/**
 * The phone Calendar (spec "Mobile (below 768px)"): the shown month's days that have items under sticky headings,
 * today first, then "No date" last. Rows are table-like with the group bar; a tap opens the item panel (where the date
 * is edited). No drag.
 */
export function AgendaList({ entries, undated, month, today, column, byTime }: {
  entries: CalendarEntry[];
  undated: Item[];
  month: string;
  today: string;
  column: Column;
  byTime: boolean;
}) {
  const days = useMemo(() => agendaDays(month, entries, { today, byTime }), [month, entries, today, byTime]);
  return (
    <div className="min-h-0 flex-1 overflow-y-auto">
      {days.length === 0 ? <p className="px-4 py-3 text-sm text-muted-foreground">No items in {formatMonth(month)}.</p> : null}
      {days.map(({ day, entries: list }) => (
        <AgendaSection key={day} title={day === today ? `Today · ${formatDayName(day)}` : formatDayName(day)}>
          {list.map((entry) => <EntryRow key={entry.item.id} entry={entry} column={column} today={today} />)}
        </AgendaSection>
      ))}
      {undated.length > 0 ? (
        <AgendaSection title={`No date · ${undated.length}`}>
          {undated.map((item) => <AgendaRow key={item.id} item={item} />)}
        </AgendaSection>
      ) : null}
    </div>
  );
}

function AgendaSection({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section aria-label={title}>
      <h3 className="sticky top-0 z-[1] flex h-8 items-center border-b border-grid-line bg-header-bg px-4 text-xs font-medium tabular-nums">{title}</h3>
      <ul>{children}</ul>
    </section>
  );
}

function EntryRow({ entry, column, today }: { entry: CalendarEntry; column: Column; today: string }) {
  const overdue = useOverdue(entry, column, today);
  const when = entry.kind === "range"
    ? entry.value.from === entry.value.to ? undefined : formatTimeline(entry.value)
    : dateSettings(column.settings).includeTime ? entry.value.time : undefined;
  return <AgendaRow item={entry.item} when={when} overdue={overdue} />;
}

/** One item: the group bar, the name, and its time or range at the right. Overdue, the text is the overdue red. */
function AgendaRow({ item, when, overdue = false }: { item: Item; when?: string; overdue?: boolean }) {
  const api = useBoardApi();
  return (
    <li>
      <button
        type="button"
        title={overdue ? "Overdue" : undefined}
        className={cn(
          "relative flex h-11 w-full min-w-0 items-center gap-3 border-b border-grid-line pr-4 pl-5 text-left text-sm font-medium outline-none",
          "hover:bg-row-hover focus-visible:ring-2 focus-visible:ring-cell-focus focus-visible:ring-inset",
          overdue && "text-destructive",
        )}
        onClick={() => openItem(item.id)}
      >
        <GroupBar color={groupColor(item, api.board.groups)} />
        <span className={cn("min-w-0 flex-1 truncate", overdue && "underline decoration-dotted underline-offset-4")}>
          {overdue ? <span className="sr-only">Overdue: </span> : null}
          {item.name}
        </span>
        {when ? <span className={cn("shrink-0 text-xs tabular-nums", !overdue && "text-muted-foreground")}>{when}</span> : null}
      </button>
    </li>
  );
}
