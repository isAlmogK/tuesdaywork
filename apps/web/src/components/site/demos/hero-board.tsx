"use client";

import { ChevronDownIcon } from "lucide-react";
import { accentColor, solidColor, solidLabelStyle } from "@/columns/shared/label-colors";
import { cn } from "@/lib/utils";
import { HERO } from "../content";
import { DEMO_COLORS, type DemoStatus, summary } from "../status-demo-logic";
import { DemoFrame } from "./demo-frame";
import { cycleRow, HERO_INITIAL, HERO_PROMPT, HERO_STEPS, type HeroRow, type HeroStatus } from "./hero-board-logic";
import { usePlayOnView } from "./use-play-on-view";

const GROUP = "blue"; // a group colour, never a status hue (DESIGN.md)

const statusStyle = (s: HeroStatus) => solidLabelStyle(s === "To Do" ? "blue" : DEMO_COLORS[s]);
const started = (rows: HeroRow[]) => rows.filter((r) => r.status !== "To Do").map((r) => r.status as DemoStatus);

/** "2 In Progress, 1 Done, 2 To Do": the summary bar in words, for the live region. */
function spoken(rows: HeroRow[]) {
  const counts = summary(started(rows)).map((s) => `${Math.round(s.share * started(rows).length)} ${s.status}`);
  const idle = rows.length - started(rows).length;
  return [...counts, ...(idle ? [`${idle} To Do`] : [])].join(", ");
}

/**
 * The hero's board, built from the app's tokens: a Launch board where Claude adds five tasks (each name types in),
 * then their statuses fill and the summary bar follows. Once it has played, each status cell cycles on click.
 * Every row has a fixed height, and empty rows (and the summary row, until the last task is in) are only transparent,
 * so nothing shifts while it plays.
 * compact (the app's first-run screen, where it is decoration in a narrower column): no Owner or Due columns, no Replay.
 */
export function HeroBoardDemo({ compact = false }: { compact?: boolean } = {}) {
  const { ref, state, setState, done, replay } = usePlayOnView(HERO_INITIAL, HERO_STEPS);
  const typed = state.rows.filter((r) => r.typed > 0).length;
  const bar = summary(started(state.rows));

  return (
    <DemoFrame
      frameRef={ref} height="var(--hero-board-h)" label={HERO.demoLabel} done={done} onReplay={compact ? undefined : replay}
      className="[--hero-board-h:26rem] md:[--hero-board-h:30rem]"
    >
      <div className="flex items-end justify-between gap-4 border-b px-3 md:flex-col md:items-start md:justify-start md:gap-0 md:px-6 md:pt-4">
        <p className="flex h-11 items-center text-base font-semibold md:h-auto">Launch</p>
        <div className="flex h-11 items-end gap-5 md:mt-1 md:h-9">
          <span className="-mb-px flex h-full items-center border-b-2 border-primary px-0.5 text-sm font-medium text-foreground">Table</span>
          <span className="-mb-px flex h-full items-center border-b-2 border-transparent px-0.5 text-sm font-medium text-muted-foreground">Kanban</span>
        </div>
      </div>

      <div className="flex h-11 items-center px-3 md:h-14 md:px-6">
        <p
          className={cn(
            "inline-flex h-8 max-w-full items-center gap-2 rounded-sm border px-2.5 text-[0.8125rem] transition-[opacity,transform] duration-300 md:text-sm",
            state.prompt ? "translate-y-0 opacity-100" : "translate-y-1 opacity-0",
          )}
        >
          <span className="font-semibold">Claude</span>
          <span className="min-w-0 truncate text-foreground/80">{HERO_PROMPT}</span>
        </p>
      </div>

      <div className="px-3 md:px-6">
        <div className="flex h-10 items-center gap-1.5 px-1 text-base font-semibold md:h-12" style={{ color: accentColor(GROUP) }}>
          <ChevronDownIcon className="size-4" aria-hidden />
          This week
          <span className="ml-1 text-[0.8125rem] font-normal text-muted-foreground tabular-nums">
            {typed} {typed === 1 ? "item" : "items"}
          </span>
        </div>
        <table className="w-full table-fixed border-collapse text-sm">
          <caption className="sr-only">Launch, This week</caption>
          <colgroup>
            <col className="w-1" />
            <col />
            {compact ? null : <col className="hidden w-[8rem] sm:table-column md:w-[10rem]" />}
            <col className="w-[8rem] md:w-[11rem]" />
            {compact ? null : <col className="hidden w-[6.5rem] sm:table-column md:w-[8rem]" />}
          </colgroup>
          <thead>
            <tr className="h-9 bg-header-bg text-[0.8125rem] text-muted-foreground md:h-10">
              <td aria-hidden className="bg-background" />
              <th scope="col" className="border border-grid-line px-3 text-left font-normal">Item</th>
              {compact ? null : <th scope="col" className="hidden border border-grid-line px-3 font-normal sm:table-cell">Owner</th>}
              <th scope="col" className="border border-grid-line px-3 font-normal">Status</th>
              {compact ? null : <th scope="col" className="hidden border border-grid-line px-3 font-normal sm:table-cell">Due</th>}
            </tr>
          </thead>
          <tbody>
            {state.rows.map((row, i) => (
              // Collapsed borders belong to the table, not the row, so an empty row also clears its own lines.
              <tr key={row.name} className={cn("h-10 transition-opacity duration-200", row.typed === 0 && "opacity-0 [&>*]:border-transparent")}>
                <td aria-hidden style={{ background: solidColor(GROUP) }} />
                <th scope="row" className="truncate border border-grid-line px-3 text-left font-medium">
                  {row.name.slice(0, row.typed)}
                </th>
                {compact ? null : (
                  <td className="hidden border border-grid-line px-3 sm:table-cell">
                    <span className="flex items-center justify-center gap-2">
                      <span aria-hidden className="flex size-6 shrink-0 items-center justify-center rounded-full bg-muted text-[0.6875rem] font-medium text-muted-foreground">
                        {row.owner[0]}
                      </span>
                      <span className="truncate">{row.owner}</span>
                    </span>
                  </td>
                )}
                <td className="border border-grid-line p-0">
                  <button
                    type="button" disabled={!done} onClick={() => setState((s) => cycleRow(s, i))}
                    aria-label={`${row.status}. Change the status of ${row.name}`}
                    className="flex h-10 w-full items-center justify-center px-2 font-medium transition-colors duration-300 outline-none focus-visible:ring-3 focus-visible:ring-ring focus-visible:ring-inset disabled:cursor-default"
                    style={statusStyle(row.status)}
                  >
                    <span className="truncate">{row.status}</span>
                  </button>
                </td>
                {compact ? null : <td className="hidden border border-grid-line px-3 text-center tabular-nums sm:table-cell">{row.due}</td>}
              </tr>
            ))}
            <tr className={cn("h-10 transition-opacity duration-200 md:h-12", typed < state.rows.length && "opacity-0 [&>*]:border-transparent")}>
              <td aria-hidden style={{ background: solidColor(GROUP) }} />
              <td className="truncate border border-grid-line px-3 text-[0.8125rem] text-muted-foreground">
                <span aria-live="polite">{done ? spoken(state.rows) : ""}</span>
              </td>
              {compact ? null : <td className="hidden border border-grid-line sm:table-cell" />}
              <td className="border border-grid-line px-2">
                <div aria-hidden className="flex h-6 overflow-hidden rounded-sm">
                  {bar.map((s) => (
                    <div
                      key={s.status}
                      className="h-full transition-[flex-grow] duration-300"
                      style={{ flexGrow: s.share, flexBasis: 0, background: solidColor(DEMO_COLORS[s.status]) }}
                    />
                  ))}
                </div>
              </td>
              {compact ? null : <td className="hidden border border-grid-line sm:table-cell" />}
            </tr>
          </tbody>
        </table>
      </div>
    </DemoFrame>
  );
}
