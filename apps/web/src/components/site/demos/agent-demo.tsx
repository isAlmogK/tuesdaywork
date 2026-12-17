"use client";

import { CheckIcon, ChevronDownIcon } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { accentColor, solidColor, solidLabelStyle } from "@/columns/shared/label-colors";
import { cn } from "@/lib/utils";
import { DEMO_COLORS } from "../status-demo-logic";
import { AGENT_ASK, AGENT_INITIAL, AGENT_LABEL, AGENT_REPLY, AGENT_ROWS, AGENT_STEPS, AGENT_TOOLS } from "./agent-logic";
import { DemoFrame } from "./demo-frame";
import { usePlayOnView } from "./use-play-on-view";

const GROUP = "blue"; // a group colour, never a status hue (DESIGN.md)
const FLASH_MS = 400;

/** Everything in the frame is always laid out; what hasn't happened yet is only transparent, so nothing shifts. */
const enter = (shown: boolean) =>
  cn("transition-[opacity,transform] duration-[250ms]", shown ? "translate-y-0 opacity-100" : "translate-y-1 opacity-0");

/** The indexes whose date just moved, for FLASH_MS: the Due cell takes the selected-row tint, then fades back. */
function useFlash(moved: boolean[]) {
  const prev = useRef(moved);
  const [flash, setFlash] = useState<number[]>([]);
  useEffect(() => {
    const fresh = moved.flatMap((m, i) => (m && !prev.current[i] ? [i] : []));
    prev.current = moved;
    if (fresh.length === 0) return;
    setFlash((f) => [...f, ...fresh]);
    const t = window.setTimeout(() => setFlash((f) => f.filter((i) => !fresh.includes(i))), FLASH_MS);
    return () => window.clearTimeout(t);
  }, [moved]);
  return flash;
}

/**
 * The Agents section's demo: you ask Claude to move what's overdue and say what's stuck. Its MCP tool calls appear one
 * by one, the overdue due dates on the Launch board change (each flashing as it does), and Claude replies.
 * Chat on the left and the board on the right from lg (at md the demo column is too narrow to split), stacked below.
 */
export function AgentDemo() {
  const { ref, state, done, replay } = usePlayOnView(AGENT_INITIAL, AGENT_STEPS);
  const flash = useFlash(state.moved);

  return (
    <DemoFrame
      frameRef={ref} height="var(--agent-demo-h)" label={AGENT_LABEL} done={done} onReplay={replay}
      className="[--agent-demo-h:34rem] lg:[--agent-demo-h:30rem]"
    >
      <div className="grid lg:h-[30rem] lg:grid-cols-12">
        <div className="flex flex-col gap-2 border-b p-3 md:px-5 lg:col-span-5 lg:gap-3 lg:border-r lg:border-b-0 lg:p-5">
          <div className={cn("ml-auto max-w-[90%] rounded-lg bg-muted px-3 py-1.5 text-[0.8125rem] md:py-2 md:text-sm", enter(state.asked))}>
            <p className="font-semibold">You</p>
            <p className="mt-0.5">{AGENT_ASK}</p>
          </div>

          <ul className="space-y-0.5 font-mono md:space-y-1 text-[0.8125rem]">
            {AGENT_TOOLS.map((call, k) => {
              const [tool, ...rest] = call.split("  ");
              return (
                <li key={call} className={cn("flex h-5 min-w-0 items-center gap-2 md:h-6", enter(k < state.calls))}>
                  <CheckIcon className="size-4 shrink-0 text-muted-foreground" aria-hidden />
                  <span className="shrink-0">{tool}</span>
                  <span className="min-w-0 truncate text-muted-foreground">{rest.join("  ")}</span>
                </li>
              );
            })}
          </ul>

          <div className={cn("max-w-[90%] rounded-lg border px-3 py-1.5 text-[0.8125rem] md:py-2 md:text-sm", enter(state.replied))}>
            <p className="font-semibold">Claude</p>
            <p className="mt-0.5">{AGENT_REPLY}</p>
          </div>
        </div>

        <div className="px-3 pb-3 md:px-5 lg:col-span-7 lg:pt-3">
          <div className="flex h-9 items-center gap-1.5 px-1 text-base font-semibold lg:h-12" style={{ color: accentColor(GROUP) }}>
            <ChevronDownIcon className="size-4" aria-hidden />
            This week
            <span className="ml-1 text-[0.8125rem] font-normal text-muted-foreground tabular-nums">{AGENT_ROWS.length} items</span>
          </div>
          <table className="w-full table-fixed border-collapse text-sm">
            <caption className="sr-only">Launch, This week</caption>
            <colgroup>
              <col className="w-1" />
              <col />
              <col className="w-[7.5rem]" />
              <col className="w-[4.75rem]" />
            </colgroup>
            <thead>
              <tr className="h-9 bg-header-bg text-[0.8125rem] text-muted-foreground md:h-10">
                <td aria-hidden className="bg-background" />
                <th scope="col" className="border border-grid-line px-3 text-left font-normal">Item</th>
                <th scope="col" className="border border-grid-line px-3 font-normal">Status</th>
                <th scope="col" className="border border-grid-line px-3 font-normal">Due</th>
              </tr>
            </thead>
            <tbody>
              {AGENT_ROWS.map((row, i) => (
                <tr key={row.name} className="h-10">
                  <td aria-hidden style={{ background: solidColor(GROUP) }} />
                  <th scope="row" className="truncate border border-grid-line px-3 text-left font-medium">{row.name}</th>
                  <td className="border border-grid-line p-0">
                    <span className="flex h-10 items-center justify-center px-2 font-medium" style={solidLabelStyle(DEMO_COLORS[row.status])}>
                      <span className="truncate">{row.status}</span>
                    </span>
                  </td>
                  <td
                    className={cn(
                      "border border-grid-line px-2 text-center tabular-nums transition-colors duration-[400ms]",
                      flash.includes(i) && "bg-row-selected",
                      row.overdue && !state.moved[i] && "text-destructive",
                    )}
                  >
                    {state.moved[i] ? row.next : row.due}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </DemoFrame>
  );
}
