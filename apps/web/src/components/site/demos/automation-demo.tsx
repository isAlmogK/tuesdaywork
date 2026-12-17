"use client";

import { BellIcon, ChevronDownIcon } from "lucide-react";
import { Fragment } from "react";
import { accentColor, labelStyle, solidColor, solidLabelStyle } from "@/columns/shared/label-colors";
import { cn } from "@/lib/utils";
import { DEMO_COLORS, type DemoStatus } from "../status-demo-logic";
import { AUTOMATION_INITIAL, AUTOMATION_LABEL, AUTOMATION_RULE, AUTOMATION_STEPS, type AutomationState } from "./automation-logic";
import { DemoFrame } from "./demo-frame";
import { usePlayOnView } from "./use-play-on-view";

const MOVER = { name: "Launch checklist", owner: "Maya" };

/** Group colours, never status hues (DESIGN.md). Each group has one fixed row and a slot for Launch checklist. */
const GROUPS = [
  { name: "This week", color: "blue", row: { name: "Record the onboarding video", owner: "Priya", status: "In Progress" } },
  { name: "Shipped", color: "purple", row: { name: "Press kit", owner: "Maya", status: "Done" } },
] as const;

/** Odd words of the rule are its blanks: chips in the soft blue, and the status value in its own solid green. */
function Rule() {
  return (
    <p className="min-w-0 text-[0.8125rem] leading-7 md:text-sm">
      {AUTOMATION_RULE.map((part, i) => (
        <Fragment key={part}>
          {i > 0 && !part.startsWith(",") ? " " : null}
          {i % 2 === 1 ? (
            <span className="rounded-sm px-1.5 py-0.5 font-medium whitespace-nowrap" style={part === "Done" ? solidLabelStyle("green") : labelStyle("blue")}>
              {part}
            </span>
          ) : part}
        </Fragment>
      ))}
    </p>
  );
}

function StatusCell({ status }: { status: DemoStatus }) {
  return (
    <td className="border border-grid-line p-0">
      <span className="flex h-10 items-center justify-center px-2 font-medium transition-colors duration-300" style={solidLabelStyle(DEMO_COLORS[status])}>
        <span className="truncate">{status}</span>
      </span>
    </td>
  );
}

function Row({ name, owner, status, color, shown = true }: { name: string; owner: string; status: DemoStatus; color: string; shown?: boolean }) {
  return (
    // Collapsed borders belong to the table, so a hidden row also clears its own lines (as on the hero board).
    <tr aria-hidden={!shown} className={cn("h-10 transition-opacity duration-300", !shown && "opacity-0 [&>*]:border-transparent")}>
      <td aria-hidden style={{ background: solidColor(color) }} />
      <th scope="row" className="truncate border border-grid-line px-3 text-left font-medium">{name}</th>
      <td className="hidden truncate border border-grid-line px-3 text-center sm:table-cell">{owner}</td>
      <StatusCell status={status} />
    </tr>
  );
}

const inProgress = (s: AutomationState) => (s.moved ? 1 : 2);

/**
 * The automation tab's demo: a rule in words on top, and a board with This week and Shipped. Launch checklist's
 * status turns Done, the rule moves it to Shipped (both groups keep a slot for it, so nothing shifts: one copy fades
 * out as the other fades in), and Dana's notification appears top right.
 */
export function AutomationDemo() {
  const { ref, state, done, replay } = usePlayOnView(AUTOMATION_INITIAL, AUTOMATION_STEPS);

  return (
    <DemoFrame
      frameRef={ref} height="var(--automation-demo-h)" label={AUTOMATION_LABEL} done={done} onReplay={replay}
      className="[--automation-demo-h:24rem] sm:[--automation-demo-h:22rem]"
    >
      <div className="flex flex-col gap-2 px-3 pt-3 md:flex-row md:items-center md:justify-between md:gap-4 md:px-5 md:pt-4">
        <Rule />
        <p
          className={cn(
            "inline-flex h-8 max-w-full shrink-0 items-center gap-2 self-start rounded-sm border px-2.5 text-[0.8125rem] transition-[opacity,transform] duration-300 md:self-auto",
            state.notified ? "translate-y-0 opacity-100" : "translate-y-1 opacity-0",
          )}
        >
          <BellIcon className="size-4 shrink-0 text-muted-foreground" aria-hidden />
          <span className="min-w-0 truncate"><span className="font-semibold">Dana:</span> {MOVER.name} moved to Shipped</span>
        </p>
      </div>

      <div className="space-y-1 px-3 pt-1 md:px-5 md:pt-2">
        {GROUPS.map((g, gi) => {
          const count = gi === 0 ? inProgress(state) : 3 - inProgress(state);
          const shown = gi === 0 ? !state.moved : state.moved;
          return (
            <div key={g.name}>
              <div className="flex h-9 items-center gap-1.5 px-1 text-base font-semibold md:h-10" style={{ color: accentColor(g.color) }}>
                <ChevronDownIcon className="size-4" aria-hidden />
                {g.name}
                <span className="ml-1 text-[0.8125rem] font-normal text-muted-foreground tabular-nums">
                  {count} {count === 1 ? "item" : "items"}
                </span>
              </div>
              <table className="w-full table-fixed border-collapse text-sm">
                <caption className="sr-only">Launch, {g.name}</caption>
                <colgroup>
                  <col className="w-1" />
                  <col />
                  <col className="hidden w-[7rem] sm:table-column md:w-[9rem]" />
                  <col className="w-[7.5rem] md:w-[10rem]" />
                </colgroup>
                <tbody>
                  <Row {...g.row} color={g.color} />
                  <Row
                    {...MOVER} color={g.color} shown={shown}
                    status={gi === 1 || state.flipped ? "Done" : "In Progress"}
                  />
                </tbody>
              </table>
            </div>
          );
        })}
      </div>
    </DemoFrame>
  );
}
