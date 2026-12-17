"use client";

import { ChevronDownIcon } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { accentColor, solidColor, solidLabelStyle } from "@/columns/shared/label-colors";
import { cn } from "@/lib/utils";
import { DEMO_COLORS } from "../status-demo-logic";
import { DemoFrame } from "./demo-frame";
import {
  IN_APP_APPLIED, IN_APP_APPLY, IN_APP_ASK, IN_APP_INITIAL, IN_APP_INTRO, IN_APP_LABEL, IN_APP_PLAN, IN_APP_ROWS,
  IN_APP_STEPS, IN_APP_TODAY, IN_APP_UNDO, IN_APP_UNDONE, rowAt, shortDate, toggleApply,
} from "./in-app-agent-logic";
import { usePlayOnView } from "./use-play-on-view";

const GROUP = "blue"; // a group colour, never a status hue (DESIGN.md)
const FLASH_MS = 400;

/** Everything in the frame is always laid out; what hasn't happened yet is only transparent, so nothing shifts. */
const enter = (shown: boolean) =>
  cn("transition-[opacity,transform] duration-[250ms]", shown ? "translate-y-0 opacity-100" : "translate-y-1 opacity-0");

/** True for FLASH_MS after `applied` changes: the changed cells take the selected-row tint, then fade back. */
function useFlash(applied: boolean) {
  const prev = useRef(applied);
  const [flash, setFlash] = useState(false);
  useEffect(() => {
    if (prev.current === applied) return;
    prev.current = applied;
    setFlash(true);
    const t = window.setTimeout(() => setFlash(false), FLASH_MS);
    return () => window.clearTimeout(t);
  }, [applied]);
  return flash;
}

/** The owner's initial and name; on phones only the name, so the item names keep their room. */
function Owner({ name }: { name: string }) {
  return (
    <span className="flex items-center gap-2">
      <span aria-hidden className="hidden size-6 shrink-0 items-center justify-center rounded-full bg-muted text-[0.6875rem] font-medium text-muted-foreground sm:flex">
        {name[0]}
      </span>
      <span className="truncate">{name}</span>
    </span>
  );
}

/**
 * The "Agent inside Tuesday" demo: the Launch board with the agent's chat docked on its right from lg (stacked above
 * it below lg, where a docked chat would be too narrow). You ask it to plan next week; it replies with a three-line plan and Apply; on Apply three due dates and one
 * owner change, each flashing as it does. Once it has played, Apply and Undo work on click.
 */
export function InAppAgentDemo() {
  const { ref, state, setState, done, replay } = usePlayOnView(IN_APP_INITIAL, IN_APP_STEPS);
  const flash = useFlash(state.applied);

  return (
    <DemoFrame
      frameRef={ref} height="var(--in-app-demo-h)" label={IN_APP_LABEL} done={done} onReplay={replay}
      className="[--in-app-demo-h:44rem] lg:[--in-app-demo-h:28rem]"
    >
      <div className="flex flex-col lg:h-[28rem] lg:flex-row">
        <div className="min-w-0 flex-1 px-3 pb-3 md:px-5">
          <p className="flex h-11 items-center text-base font-semibold md:h-14">Launch</p>
          <div className="flex h-9 items-center gap-1.5 px-1 text-base font-semibold md:h-12" style={{ color: accentColor(GROUP) }}>
            <ChevronDownIcon className="size-4" aria-hidden />
            This week
            <span className="ml-1 text-[0.8125rem] font-normal text-muted-foreground tabular-nums">{IN_APP_ROWS.length} items</span>
          </div>
          <table className="w-full table-fixed border-collapse text-sm">
            <caption className="sr-only">Launch, This week</caption>
            <colgroup>
              <col className="w-1" />
              <col />
              <col className="w-[4.5rem] sm:w-[6.25rem] lg:w-[7.5rem]" />
              <col className="hidden w-[8rem] lg:table-column" />
              <col className="w-[4.75rem]" />
            </colgroup>
            <thead>
              <tr className="h-9 bg-header-bg text-[0.8125rem] text-muted-foreground md:h-10">
                <td aria-hidden className="bg-background" />
                <th scope="col" className="border border-grid-line px-3 text-left font-normal">Item</th>
                <th scope="col" className="border border-grid-line px-3 font-normal">Owner</th>
                <th scope="col" className="hidden border border-grid-line px-3 font-normal lg:table-cell">Status</th>
                <th scope="col" className="border border-grid-line px-3 font-normal">Due</th>
              </tr>
            </thead>
            <tbody>
              {IN_APP_ROWS.map((base) => {
                const row = rowAt(base, state.applied);
                const late = row.due < IN_APP_TODAY;
                return (
                  <tr key={row.name} className="h-10">
                    <td aria-hidden style={{ background: solidColor(GROUP) }} />
                    <th scope="row" className="truncate border border-grid-line px-3 text-left font-medium">{row.name}</th>
                    <td className={cn("border border-grid-line px-2", base.plan?.owner && "transition-colors duration-[400ms]", base.plan?.owner && flash && "bg-row-selected")}>
                      <Owner name={row.owner} />
                    </td>
                    <td className="hidden border border-grid-line p-0 lg:table-cell">
                      <span className="flex h-10 items-center justify-center px-2 font-medium" style={solidLabelStyle(DEMO_COLORS[row.status])}>
                        <span className="truncate">{row.status}</span>
                      </span>
                    </td>
                    <td
                      className={cn(
                        "border border-grid-line px-2 text-center tabular-nums",
                        base.plan?.due && "transition-colors duration-[400ms]",
                        base.plan?.due && flash && "bg-row-selected",
                        late && "text-destructive",
                      )}
                    >
                      {shortDate(row.due)}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>

        <div className="order-first flex flex-col gap-2 border-b p-3 md:px-5 lg:order-none lg:w-[22rem] lg:shrink-0 lg:gap-3 lg:border-b-0 lg:border-l lg:p-4">
          <p className="hidden h-7 items-center text-[0.8125rem] font-semibold text-muted-foreground lg:flex">Agent</p>
          <div className={cn("ml-auto max-w-[90%] rounded-lg bg-muted px-3 py-1.5 text-[0.8125rem] md:py-2 md:text-sm", enter(state.asked))}>
            <p className="font-semibold">You</p>
            <p className="mt-0.5">{IN_APP_ASK}</p>
          </div>

          <div className={cn("rounded-lg border px-3 py-2 text-[0.8125rem] md:text-sm", enter(state.replied))}>
            <p className="font-semibold">Agent</p>
            <p className="mt-0.5">{IN_APP_INTRO}</p>
            <ol className="mt-1.5 space-y-1">
              {IN_APP_PLAN.map((line, k) => (
                <li key={line.item} className={cn("flex min-w-0 gap-1.5", enter(k < state.lines))}>
                  <span className="shrink-0 text-muted-foreground tabular-nums">{k + 1}.</span>
                  <span className="min-w-0">
                    <span className="font-medium">{line.item}</span>
                    <span className="text-muted-foreground">: {line.change}</span>
                  </span>
                </li>
              ))}
            </ol>
            <div className={cn("mt-2 flex items-center gap-3", enter(state.offered))}>
              <button
                type="button" disabled={!done} onClick={() => setState(toggleApply)}
                className={cn(
                  "inline-flex h-11 items-center rounded-sm px-4 text-sm font-medium transition-transform duration-150 outline-none focus-visible:ring-3 focus-visible:ring-ring disabled:cursor-default",
                  state.applied ? "border bg-background text-foreground" : "bg-primary text-primary-foreground",
                  state.pressed && "scale-95",
                )}
              >
                {state.applied ? IN_APP_UNDO : IN_APP_APPLY}
              </button>
            </div>
            <p aria-live="polite" className={cn("mt-2 text-[0.8125rem] text-muted-foreground", enter(state.applied || state.clicked))}>
              {state.applied ? IN_APP_APPLIED : IN_APP_UNDONE}
            </p>
          </div>
        </div>
      </div>
    </DemoFrame>
  );
}
