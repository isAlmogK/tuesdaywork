"use client";

import { PeopleAvatars } from "@/columns/people/avatars";
import { solidColor } from "@/columns/shared/label-colors";
import type { Column, Group, Item } from "@/lib/types";
import { cn } from "@/lib/utils";
import { useBoardApi } from "../board-context";
import { GroupBar } from "./group-bar";
import { STICKY_EDGE } from "./layout";
import { summarize, type Summary } from "./summary";

export function SummaryRow({ group, items, columns, template }: { group: Group; items: Item[]; columns: Column[]; template: string }) {
  return (
    <div role="row" aria-label={`${group.name} summary`} className="grid h-full border-b border-grid-line text-xs text-muted-foreground" style={{ gridTemplateColumns: template }}>
      <div role="gridcell" className={cn("sticky left-0 z-[1] bg-background", STICKY_EDGE)}>
        <GroupBar color={group.color} />
      </div>
      {columns.map((column) => <SummaryCell key={column.id} column={column} items={items} />)}
      <div role="presentation" />
    </div>
  );
}

function SummaryCell({ column, items }: { column: Column; items: Item[] }) {
  const api = useBoardApi();
  const summary = summarize(column, items, undefined, api.cellContext);
  return (
    <div role="gridcell" data-column={column.title} className="flex min-w-0 items-center border-l border-grid-line px-cell">
      {summary ? <SummaryView summary={summary} column={column} /> : null}
    </div>
  );
}

function SummaryView({ summary, column }: { summary: Summary; column: Column }) {
  const api = useBoardApi();
  if (summary.kind === "text") return <span className="truncate tabular-nums">{summary.text}</span>;
  if (summary.kind === "people") return <PeopleAvatars ids={summary.ids} members={api.members} max={4} />;
  const counted = summary.segments.reduce((n, s) => n + s.count, 0);
  const described = summary.segments.map((s) => `${s.count} ${s.label.name}`).join(", ");
  return (
    <div role="img" aria-label={`${column.title}: ${described || "no values"}`} className="flex h-5 w-full overflow-hidden rounded-sm bg-muted">
      {summary.segments.map((s) => (
        <div key={s.label.id} title={`${s.label.name}: ${s.count}`} style={{ flexGrow: s.count, backgroundColor: solidColor(s.label.color) }} />
      ))}
      {/* Items without a value stay as the muted background. */}
      <div style={{ flexGrow: summary.total - counted }} />
    </div>
  );
}
