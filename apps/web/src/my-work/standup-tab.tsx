"use client";

import { ChevronLeftIcon, ChevronRightIcon, CircleCheckIcon, CircleIcon, CirclePauseIcon, CopyIcon, type LucideIcon } from "lucide-react";
import Link from "next/link";
import { useEffect, useState } from "react";
import { solidColor } from "@/columns/shared/label-colors";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import { cn } from "@/lib/utils";
import { openAsTeam } from "./my-work-row";
import { WEEKDAYS } from "./standup-days";
import { byBoard, dayLabel, formatStandup, type Standup, type StandupLine } from "./standup-text";
import { copyText, loadStandup } from "./use-standup";

type PartKind = "done" | "planned" | "blocked";
// The state each line is in. Only the done check takes colour (the green of a finished task, as in My Work).
const PART_ICON: Record<PartKind, LucideIcon> = { done: CircleCheckIcon, planned: CircleIcon, blocked: CirclePauseIcon };

/**
 * One part of the report as a card: its title, count and range, then its lines under their board's name. A line opens
 * the item on its board (as its team, when that isn't the active one). Planned lines end with their date, in the
 * overdue colour once it has passed.
 */
function PartCard({ kind, title, range, lines, empty, manyTeams, today, activeTeamId, className }: {
  kind: PartKind; title: string; range?: string; lines: StandupLine[]; empty: string; manyTeams: boolean; today: string; activeTeamId: string; className?: string;
}) {
  const Icon = PART_ICON[kind];
  const tone = kind === "done" ? { color: solidColor("green") } : undefined;
  return (
    <section aria-label={title} className={cn("min-w-0 overflow-hidden rounded-lg border bg-card", className)}>
      <div className="flex items-center gap-2 border-b border-grid-line px-4 py-3">
        <Icon aria-hidden className={cn("size-4 shrink-0", !tone && "text-muted-foreground")} style={tone} />
        <h2 className="text-sm font-semibold">{title}</h2>
        <span className="text-xs tabular-nums text-muted-foreground">{lines.length}</span>
        {range ? <span className="ml-auto truncate text-xs tabular-nums text-muted-foreground">{range}</span> : null}
      </div>
      {lines.length === 0 ? <p className="px-4 py-4 text-sm text-muted-foreground">{empty}</p> : (
        <div className="pb-2">
          {byBoard(lines, manyTeams).map((g) => (
            <div key={g.board}>
              <p className="truncate px-4 pt-3 pb-1 text-xs font-medium text-muted-foreground">{g.board}</p>
              <ul role="list" aria-label={`${title}: ${g.board}`}>
                {g.lines.map((l) => {
                  const href = `/boards/${l.boardId}?item=${l.id}`;
                  const overdue = kind === "planned" && l.date !== null && l.date < today;
                  return (
                    <li key={`${l.teamId}:${l.id}`}>
                      <Link href={href} onClick={l.teamId === activeTeamId ? undefined : (e) => void openAsTeam(e, l, href)}
                        className="flex min-h-9 items-center gap-2.5 px-4 py-1 text-sm hover:bg-row-hover focus-visible:bg-row-hover focus-visible:outline-none pointer-coarse:min-h-11">
                        <Icon aria-hidden className={cn("size-3.5 shrink-0", !tone && "text-muted-foreground")} style={tone} />
                        <span className="min-w-0 flex-1 truncate">
                          {l.parentName ? <span className="text-muted-foreground">{l.parentName} › </span> : null}{l.name}
                        </span>
                        {kind === "planned" && l.date ? (
                          <span className={cn("shrink-0 rounded-md border px-2 py-0.5 text-xs tabular-nums", overdue ? "border-destructive/40 font-medium text-destructive" : "text-muted-foreground")}>
                            {overdue ? <span className="sr-only">Overdue: </span> : null}{dayLabel(l.date)}
                          </span>
                        ) : null}
                      </Link>
                    </li>
                  );
                })}
              </ul>
            </div>
          ))}
        </div>
      )}
    </section>
  );
}

/** My Work's Standup tab: your days, the report since your last standup as cards (Done and Planned side by side when
 *  wide, Blocked under them when it has items), and Copy, which puts the report on the clipboard as Markdown (specs
 *  2026-12-01-tuesday-standup-report-design.md and 2026-12-08-tuesday-boards-my-work-updates-design.md). */
export function StandupTab({ days, onDaysChange, today, manyTeams, teamId, activeTeamId }: {
  days: number[]; onDaysChange(days: number[]): void; today: string; manyTeams: boolean; activeTeamId: string;
  /** My Work's team filter: only this team's report; undefined is all teams. */
  teamId?: string;
}) {
  const [date, setDate] = useState<string | undefined>(undefined);
  const [report, setReport] = useState<Standup | null>(null);
  const [failed, setFailed] = useState(false);
  const [editing, setEditing] = useState(false);
  const [text, setText] = useState("");
  const key = days.join(",");

  useEffect(() => {
    let live = true;
    setFailed(false);
    void loadStandup(days, date, teamId).then((r) => {
      if (!live) return;
      setReport(r);
      setFailed(r === null);
      setEditing(false);
      if (r) setText(formatStandup(r, manyTeams));
    });
    return () => { live = false; };
    // days by value
  }, [key, date, manyTeams, teamId]);

  const shownDay = date ?? today;
  const toggle = (day: number) => onDaysChange(days.includes(day) ? days.filter((d) => d !== day) : [...days, day].sort((a, b) => a - b));

  return (
    <div className="pt-4">
      <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
        <div role="group" aria-label="Standup days" className="flex gap-1">
          {WEEKDAYS.map((w) => (
            <Button key={w.day} type="button" size="icon-sm" variant={days.includes(w.day) ? "default" : "outline"} aria-pressed={days.includes(w.day)}
              aria-label={w.name} className="pointer-coarse:size-11" onClick={() => toggle(w.day)}>{w.short}</Button>
          ))}
        </div>
        {report ? (
          <div className="flex items-center gap-1 text-sm tabular-nums">
            <Button type="button" size="icon-sm" variant="ghost" className="pointer-coarse:size-11" aria-label="Previous report" onClick={() => setDate(report.from)}><ChevronLeftIcon /></Button>
            <span>{dayLabel(report.from)} – {dayLabel(shownDay)}</span>
            <Button type="button" size="icon-sm" variant="ghost" className="pointer-coarse:size-11" aria-label="Next report" disabled={shownDay >= today}
              onClick={() => setDate(report.next >= today ? undefined : report.next)}><ChevronRightIcon /></Button>
          </div>
        ) : null}
        <div className="ml-auto flex items-center gap-2">
          {report ? (
            <Button type="button" variant="ghost" size="sm" className="pointer-coarse:h-11" aria-pressed={editing} onClick={() => setEditing((e) => !e)}>{editing ? "Show list" : "Edit text"}</Button>
          ) : null}
          <Button type="button" className="pointer-coarse:h-11" disabled={!report} onClick={() => void copyText(editing ? text : report ? formatStandup(report, manyTeams) : "")}>
            <CopyIcon aria-hidden />Copy
          </Button>
        </div>
      </div>
      {days.length === 0 ? <p className="mt-3 text-sm text-muted-foreground">Pick your standup days. Until then, the report covers the last 7 days.</p> : null}
      {failed ? (
        <div className="mt-3 flex items-center gap-2">
          <p role="alert" className="text-sm text-destructive">Couldn&apos;t load your standup report.</p>
          {date ? <Button type="button" variant="ghost" size="sm" className="pointer-coarse:h-11" onClick={() => setDate(undefined)}>Back to today</Button> : null}
        </div>
      ) : null}
      {report?.failed.length ? <p role="status" className="mt-3 text-sm text-muted-foreground">Couldn&apos;t load {report.failed.join(", ")}.</p> : null}
      {report && editing ? (
        <div className="mt-4 space-y-2">
          <Textarea aria-label="Standup text (Markdown)" value={text} onChange={(e) => setText(e.target.value)} rows={14} className="font-mono text-sm" />
          <Button type="button" variant="ghost" size="sm" className="pointer-coarse:h-11" onClick={() => setText(formatStandup(report, manyTeams))}>Reset</Button>
        </div>
      ) : report ? (
        // The page is the @container: two columns once the cards have room.
        <div className="mt-4 grid gap-4 @4xl:grid-cols-2">
          <PartCard kind="done" title="Done" range={`since ${dayLabel(report.from)}`} lines={report.done} manyTeams={manyTeams} today={today} activeTeamId={activeTeamId}
            empty={`Nothing marked done since ${dayLabel(report.from)}.`} />
          <PartCard kind="planned" title="Planned" range={`until ${dayLabel(report.next)}`} lines={report.planned} manyTeams={manyTeams} today={today} activeTeamId={activeTeamId}
            empty={`Nothing planned before ${dayLabel(report.next)}.`} />
          {report.blocked.length ? (
            <PartCard kind="blocked" title="Blocked" lines={report.blocked} manyTeams={manyTeams} today={today} activeTeamId={activeTeamId} empty="" className="@4xl:col-span-2" />
          ) : null}
        </div>
      ) : null}
    </div>
  );
}
