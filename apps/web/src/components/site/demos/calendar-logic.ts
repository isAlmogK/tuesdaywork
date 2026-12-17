import type { Step } from "./script";

/**
 * The Calendar tab's story (calendar-demo.tsx): December on the Launch board, its dated items as chips in their group's
 * colour. One chip is dragged to a later day, its Due date in the table below changes to match, then the change is
 * saved to the board. (Google Calendar sync is its own spec; the demo says nothing about it until it ships.)
 */
export const CAL_MONTH = "December 2026";
export const CAL_WEEKDAYS = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"] as const;
export const CAL_SYNCED = "Saved to the board";
export const CAL_LABEL =
  "A month view of the Launch board's dated items in December. Write the launch post is dragged from Wednesday, December 2 to Friday, December 4, its due date in the table below changes to Dec 4.";

/** December 2026 starts on a Tuesday: five weeks from Monday Nov 30 to Sunday Jan 3 fill the 35 cells, so cell i is Dec i. */
export const CAL_DAYS = Array.from({ length: 35 }, (_, i) => {
  if (i === 0) return { day: 30, inMonth: false };
  if (i <= 31) return { day: i, inMonth: true };
  return { day: i - 31, inMonth: false };
});

export interface CalItem { name: string; group: string; color: "blue" | "purple" | "teal"; day: number }
export const CAL_ITEMS: readonly CalItem[] = [
  { name: "Press kit: screenshots and logos", group: "Before launch", color: "blue", day: 1 },
  { name: "Write the launch post", group: "Before launch", color: "blue", day: 2 },
  { name: "Launch day", group: "Launch", color: "purple", day: 9 },
  { name: "Customer webinar", group: "After launch", color: "teal", day: 16 },
];

/** The chip the story drags, and the day it lands on. */
export const CAL_MOVE = { item: "Write the launch post", to: 4 } as const;

export interface CalState { lifted: boolean; moved: boolean; dropped: boolean; synced: boolean }
export const CAL_INITIAL: CalState = { lifted: false, moved: false, dropped: false, synced: false };

/** 0.6s the chip lifts; 0.9s it travels (0.6s); 1.6s it drops and the Due cell changes; 2.4s synced. */
export const CAL_STEPS: Step<CalState>[] = [
  { at: 600, apply: (s) => ({ ...s, lifted: true }) },
  { at: 900, apply: (s) => ({ ...s, moved: true }) },
  { at: 1600, apply: (s) => ({ ...s, lifted: false, dropped: true }) },
  { at: 2400, apply: (s) => ({ ...s, synced: true }) },
];

/** An item's day in December, as the table shows it: the dragged one changes when it drops. */
export const dayOf = (item: CalItem, s: CalState) => (item.name === CAL_MOVE.item && s.dropped ? CAL_MOVE.to : item.day);

/** "Dec 4". */
export const dueLabel = (day: number) => `Dec ${day}`;

/** A December day's place in the 7 × 5 grid. */
export const cellOf = (day: number) => ({ col: day % 7, row: Math.floor(day / 7) });

/** How far the dragged chip travels, in cells. */
export function moveOffset() {
  const item = CAL_ITEMS.find((i) => i.name === CAL_MOVE.item)!;
  const from = cellOf(item.day);
  const to = cellOf(CAL_MOVE.to);
  return { dx: to.col - from.col, dy: to.row - from.row };
}
