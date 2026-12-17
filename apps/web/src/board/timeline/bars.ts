import type { TimelineValue } from "@/columns/date/value";
import { addDays } from "@/lib/days";
import { resizeRange, shiftRange } from "../calendar/moves";
import { DAY_WIDTH, dayX, type Zoom } from "./axis";

// A Timeline row's bar (spec "Timeline (Gantt)"): 24px, from its first day across every day it covers. Dragging the
// body moves it, an end resizes it, and dragging across an empty row draws one, all in whole days.

export const BAR_HEIGHT = 24;
/** Inside padding either side of the name; the name sits this far after the bar when it doesn't fit. */
export const BAR_PADDING = 6;
// A generous average for 12px medium text, so a name that fits never truncates.
const CHAR_WIDTH = 7;

const DAY = /^\d{4}-\d{2}-\d{2}$/;
const isDay = (v: unknown): v is string => typeof v === "string" && DAY.test(v);

/** A row's range, ends in order, or null when it has none (invalid values count as none). */
export function timelineValue(raw: unknown): TimelineValue | null {
  if (!raw || typeof raw !== "object") return null;
  const { from, to } = raw as Record<string, unknown>;
  if (!isDay(from) || !isDay(to)) return null;
  return from <= to ? { from, to } : { from: to, to: from };
}

export function barGeometry(value: TimelineValue, start: string, zoom: Zoom): { left: number; width: number } {
  const left = dayX(value.from, start, zoom);
  return { left, width: dayX(value.to, start, zoom) + DAY_WIDTH[zoom] - left };
}

/** The narrowest a bar is to click or tap: a 1-day bar in Month zoom is only 4px wide. */
export const MIN_HIT_WIDTH = 12;

/** Where a bar's hit area sits, from the bar's left edge: its own width, or MIN_HIT_WIDTH centred on a narrower bar. */
export function hitArea(width: number): { offset: number; width: number } {
  return width >= MIN_HIT_WIDTH ? { offset: 0, width } : { offset: -(MIN_HIT_WIDTH - width) / 2, width: MIN_HIT_WIDTH };
}

/** Whether the name fits inside a bar this wide (else it goes after the bar). */
export function nameFits(name: string, width: number): boolean {
  return name.length * CHAR_WIDTH + BAR_PADDING * 2 <= width;
}

/** Whole days for a sideways drag of dx pixels. */
export function snapDays(dx: number, zoom: Zoom): number {
  return Math.round(dx / DAY_WIDTH[zoom]) || 0;
}

/** What the body (move) or an end (from, to) drags. */
export type DragMode = "move" | "from" | "to";

/** The range after a drag of `days`: a move keeps the length; a resize never lets `to` fall before `from`. */
export function draggedValue(value: TimelineValue, mode: DragMode, days: number): TimelineValue {
  if (mode === "move") return shiftRange(value, days);
  return resizeRange(value, mode, addDays(value[mode], days));
}

/** The range drawn from the day the drag started on to the day under the pointer, either way. */
export function drawnRange(anchor: string, day: string): TimelineValue {
  return anchor <= day ? { from: anchor, to: day } : { from: day, to: anchor };
}

export function sameRange(a: TimelineValue, b: TimelineValue): boolean {
  return a.from === b.from && a.to === b.to;
}
