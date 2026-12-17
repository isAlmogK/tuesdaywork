"use client";

import { CheckIcon } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { labelStyle, solidColor } from "@/columns/shared/label-colors";
import { cn } from "@/lib/utils";
import {
  CAL_DAYS, CAL_INITIAL, CAL_ITEMS, CAL_LABEL, CAL_MONTH, CAL_MOVE, CAL_STEPS, CAL_SYNCED, CAL_WEEKDAYS, type CalItem,
  cellOf, dayOf, dueLabel, moveOffset,
} from "./calendar-logic";
import { DemoFrame } from "./demo-frame";
import { usePlayOnView } from "./use-play-on-view";

const FLASH_MS = 400;
const MOVING = CAL_ITEMS.find((i) => i.name === CAL_MOVE.item)!;
const FROM = cellOf(MOVING.day);
const OFFSET = moveOffset();

/** True for FLASH_MS after the chip drops: the Due cell takes the selected-row tint, then fades back. */
function useFlash(dropped: boolean) {
  const prev = useRef(dropped);
  const [flash, setFlash] = useState(false);
  useEffect(() => {
    const fresh = dropped && !prev.current;
    prev.current = dropped;
    if (!fresh) return;
    setFlash(true);
    const t = window.setTimeout(() => setFlash(false), FLASH_MS);
    return () => window.clearTimeout(t);
  }, [dropped]);
  return flash;
}

/** On phones the chips are only their colour, as the cells are narrow. */
function Chip({ item, className }: { item: CalItem; className?: string }) {
  return (
    <span className={cn("mt-1 block h-1.5 truncate rounded-sm sm:h-5 sm:px-1.5 sm:text-[0.8125rem] sm:leading-5 sm:font-medium", className)} style={labelStyle(item.color)}>
      <span className="hidden sm:inline">{item.name}</span>
    </span>
  );
}

const cellClass = "min-w-0 overflow-hidden p-1 sm:p-1.5";

/**
 * The Calendar tab's demo: December on the Launch board, each dated item a chip in its group's colour. One chip lifts,
 * travels to a later day (transform only: it is laid over the grid, one cell in size) and drops; its Due date in the
 * table below changes to match, then "Saved to the board" appears. `height` sizes the frame (What's in the
 * box fits it to its 5:4 stage).
 */
export function CalendarDemo({ height = "33rem", className }: { height?: string; className?: string }) {
  const { ref, state, done, replay } = usePlayOnView(CAL_INITIAL, CAL_STEPS);
  const flash = useFlash(state.dropped);
  const byDay = new Map(CAL_ITEMS.filter((i) => i !== MOVING).map((i) => [i.day, i]));

  return (
    <DemoFrame frameRef={ref} height={height} label={CAL_LABEL} done={done} onReplay={replay} className={className}>
      <div className="flex h-11 items-center justify-between gap-3 border-b px-3 md:px-6">
        <p className="shrink-0 text-base font-semibold whitespace-nowrap">{CAL_MONTH}</p>
        <p
          className={cn(
            "inline-flex h-7 min-w-0 items-center gap-1.5 rounded-sm border px-1.5 text-[0.75rem] text-muted-foreground transition-[opacity,transform] duration-[250ms] sm:px-2 sm:text-[0.8125rem]",
            state.synced ? "translate-y-0 opacity-100" : "translate-y-1 opacity-0",
          )}
        >
          <CheckIcon className="hidden size-4 shrink-0 sm:block" aria-hidden />
          <span className="truncate">{CAL_SYNCED}</span>
        </p>
      </div>
      <div className="grid grid-cols-7 bg-header-bg text-[0.8125rem] text-muted-foreground">
        {CAL_WEEKDAYS.map((d) => <span key={d} className="flex h-8 items-center justify-center border-r border-b border-grid-line last:border-r-0">{d}</span>)}
      </div>
      <div className="relative">
        <div className="grid grid-cols-7 grid-rows-[repeat(5,2.75rem)] border-b sm:grid-rows-[repeat(5,3rem)]">
          {CAL_DAYS.map(({ day, inMonth }, i) => {
            const item = inMonth ? byDay.get(day) : undefined;
            return (
              <div key={i} className={cn(cellClass, "border-r border-b border-grid-line [&:nth-child(7n)]:border-r-0 [&:nth-last-child(-n+7)]:border-b-0")}>
                <span className={cn("block text-[0.8125rem] leading-4 tabular-nums", inMonth ? "text-foreground" : "text-muted-foreground")}>{day}</span>
                {item ? <Chip item={item} /> : null}
              </div>
            );
          })}
        </div>
        {/* The dragged chip, laid over the grid one cell in size, so a translate of 100% is exactly one day. */}
        <div
          aria-hidden
          className={cn(cellClass, "pointer-events-none absolute border-r border-transparent transition-transform duration-[600ms] ease-in-out")}
          style={{
            left: `${(FROM.col * 100) / 7}%`, top: `${FROM.row * 20}%`, width: `${100 / 7}%`, height: "20%",
            transform: state.moved ? `translate(${OFFSET.dx * 100}%, ${OFFSET.dy * 100}%)` : "translate(0, 0)",
          }}
        >
          <span className="invisible block text-[0.8125rem] leading-4">0</span>
          <Chip item={MOVING} className={cn("transition-transform duration-150", state.lifted && "scale-105")} />
        </div>
      </div>

      <div className="px-3 py-3 md:px-6">
        <table className="w-full table-fixed border-collapse text-sm">
          <caption className="sr-only">Launch, dated items</caption>
          <colgroup>
            <col className="w-1" />
            <col />
            <col className="hidden w-[9rem] sm:table-column" />
            <col className="w-[5rem]" />
          </colgroup>
          <thead>
            <tr className="h-9 bg-header-bg text-[0.8125rem] text-muted-foreground">
              <td aria-hidden className="bg-background" />
              <th scope="col" className="border border-grid-line px-3 text-left font-normal">Item</th>
              <th scope="col" className="hidden border border-grid-line px-3 font-normal sm:table-cell">Group</th>
              <th scope="col" className="border border-grid-line px-3 font-normal">Due</th>
            </tr>
          </thead>
          <tbody>
            {CAL_ITEMS.map((item) => (
              <tr key={item.name} className="h-9">
                <td aria-hidden style={{ background: solidColor(item.color) }} />
                <th scope="row" className="truncate border border-grid-line px-3 text-left font-medium">{item.name}</th>
                <td className="hidden truncate border border-grid-line px-3 text-center text-muted-foreground sm:table-cell">{item.group}</td>
                <td
                  className={cn(
                    "border border-grid-line px-2 text-center tabular-nums",
                    item === MOVING && "transition-colors duration-[400ms]",
                    item === MOVING && flash && "bg-row-selected",
                  )}
                >
                  {dueLabel(dayOf(item, state))}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </DemoFrame>
  );
}
