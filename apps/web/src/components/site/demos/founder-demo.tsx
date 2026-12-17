"use client";

import { ChevronDownIcon } from "lucide-react";
import { accentColor, labelStyle, solidColor, solidLabelStyle } from "@/columns/shared/label-colors";
import { cn } from "@/lib/utils";
import { DEMO_COLORS } from "../status-demo-logic";
import { DemoFrame } from "./demo-frame";
import { creditsLow, FOUNDER_DEMO as copy, FOUNDER_INITIAL, FOUNDER_STEPS, type FounderStatus, statusOf } from "./founder-demo-logic";
import { usePlayOnView } from "./use-play-on-view";

const GROUP = "blue"; // a group colour, never a status hue (DESIGN.md)
const statusStyle = (s: FounderStatus) => solidLabelStyle(s === "To Do" ? "blue" : DEMO_COLORS[s]);
/** Clutter leaves and the calm parts arrive with opacity and a short transform only. */
const fade = "transition-[opacity,transform] duration-300";
const shown = (on: boolean) => (on ? "translate-y-0 opacity-100" : "pointer-events-none translate-y-1 opacity-0");

/**
 * "Why I built this", as a picture: an old tool's board crowded with side panels, its seat count climbing and its AI
 * credits draining. The panels close, the counters leave, and the same board is a calm Tuesday board; Claude connects
 * and finishes the first item. Everything is drawn from the app's tokens and label colours; nothing moves the layout.
 */
export function FounderDemo({ className }: { className?: string }) {
  const { ref, state, done, replay } = usePlayOnView(FOUNDER_INITIAL, FOUNDER_STEPS);
  const low = creditsLow(state);

  return (
    <DemoFrame
      frameRef={ref} height="var(--founder-h)" label={copy.label} done={done} onReplay={replay}
      className={cn("[--founder-h:20rem]", className)}
    >
      <div className="flex h-11 items-center gap-3 border-b px-3 md:px-4">
        <p className="relative shrink-0 text-sm font-semibold whitespace-nowrap">
          <span className={cn("block", fade, state.calm ? "opacity-0" : "opacity-100")}>{copy.oldName}</span>
          <span className={cn("absolute inset-0", fade, state.calm ? "opacity-100" : "opacity-0")}>{copy.newName}</span>
        </p>
        <div className="relative h-full min-w-0 flex-1">
          {/* The old tool's counters: seats on the bill and AI credits left. */}
          <div className={cn("absolute inset-y-0 right-0 flex items-center gap-2.5", fade, shown(!state.calm))}>
            <span
              className="inline-flex h-6 items-center gap-1 rounded-sm px-1.5 text-[0.75rem] font-medium tabular-nums transition-colors duration-300"
              style={labelStyle(state.seats > 10 ? "red" : "gray")}
            >
              {copy.seats} {state.seats}
            </span>
            <span className="flex items-center gap-1.5 text-[0.75rem] text-muted-foreground">
              <span className="whitespace-nowrap">{copy.credits}</span>
              <span aria-hidden className="block h-1.5 w-12 overflow-hidden rounded-sm bg-muted sm:w-16">
                <span
                  className="block h-full origin-left transition-[transform,background-color] duration-300"
                  style={{ transform: `scaleX(${state.credits / 100})`, background: solidColor(low ? "red" : "orange") }}
                />
              </span>
              <span className="hidden w-8 tabular-nums sm:inline">{state.credits}%</span>
            </span>
          </div>
          {/* Tuesday's: Claude, connected through MCP. */}
          <div className={cn("absolute inset-y-0 right-0 flex items-center", fade, shown(state.claude))}>
            <span className="inline-flex h-7 items-center gap-1.5 rounded-sm border px-2 text-[0.8125rem]">
              <span aria-hidden className="size-2 rounded-full" style={{ background: solidColor("green") }} />
              <span className="font-semibold">{copy.claude}</span>
              <span className="text-muted-foreground">{copy.connected}</span>
            </span>
          </div>
        </div>
      </div>

      <div className="relative px-3 md:px-4">
        <div className="flex h-10 items-center gap-1.5 px-1 text-base font-semibold" style={{ color: accentColor(GROUP) }}>
          <ChevronDownIcon className="size-4" aria-hidden />
          {copy.board}
        </div>
        <table className="w-full table-fixed border-collapse text-sm">
          <colgroup>
            <col className="w-1" />
            <col />
            <col className="w-[8.5rem] sm:w-[9.5rem]" />
          </colgroup>
          <tbody>
            {copy.rows.map((row, i) => {
              const status = statusOf(i, state);
              return (
                <tr key={row.name} className="h-10">
                  <td style={{ background: solidColor(GROUP) }} />
                  <th scope="row" className="border border-grid-line px-3 text-left font-medium">
                    <span className="flex min-w-0 items-center gap-2">
                      <span className="truncate">{row.name}</span>
                      <span
                        className={cn("shrink-0 rounded-sm px-1 text-[0.6875rem] leading-4 font-medium", fade, state.calm ? "scale-90 opacity-0" : "opacity-100")}
                        style={labelStyle("gray")}
                      >
                        {copy.ai}
                      </span>
                    </span>
                  </th>
                  <td
                    className={cn("border border-grid-line px-2 text-center font-medium", i === 0 && "transition-colors duration-300")}
                    style={statusStyle(status)}
                  >
                    <span className="block truncate">{status}</span>
                  </td>
                </tr>
              );
            })}
            {/* The group's last row, as on a board: muted, no border. It fills the frame under the rows. */}
            <tr aria-hidden className="h-10">
              <td style={{ background: solidColor(GROUP) }} />
              <td colSpan={2} className="px-3 text-muted-foreground">{copy.addItem}</td>
            </tr>
          </tbody>
        </table>

        {/* The old tool's side panels, a sidebar over the board's right side down to the frame's foot. Its panels slide
            out to the right, the last one first, and the empty sidebar follows them. */}
        <div
          className={cn(
            "pointer-events-none absolute top-0 right-0 h-[calc(var(--founder-h)-2.75rem)] w-[48%] divide-y border-l bg-background md:w-[44%]",
            fade,
            state.panels > 0 ? "translate-x-0 opacity-100" : "translate-x-full opacity-0",
          )}
        >
          {copy.panels.map((p, i) => (
            <div key={p.title} className={cn("px-3 py-3", fade, i < state.panels ? "translate-x-0 opacity-100" : "translate-x-full opacity-0")}>
              <p className="truncate text-[0.8125rem] font-semibold">{p.title}</p>
              <p className="truncate text-[0.75rem] text-muted-foreground">{p.body}</p>
              <span aria-hidden className="mt-2 block h-5 rounded-sm bg-muted" />
            </div>
          ))}
        </div>
      </div>
    </DemoFrame>
  );
}
