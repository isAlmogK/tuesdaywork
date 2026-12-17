import { SECTIONS } from "../content";
import type { Step } from "./script";

/**
 * The story beside "Why I built this" (founder-demo.tsx): an old tool's board, crowded with panels, whose seat count
 * climbs (one more person buys a bundle) while its AI credits run down. Its panels close one by one, the seat counter
 * and the credit meter leave, and it is a calm Tuesday board; Claude connects and finishes the first item.
 */
export const FOUNDER_DEMO = SECTIONS.founder.demo;
export type FounderStatus = (typeof FOUNDER_DEMO.rows)[number]["status"];

export interface FounderState {
  /** Seats on the old tool's bill. */
  seats: number;
  /** AI credits left, in percent. */
  credits: number;
  /** How many of the old tool's side panels are still open, from the first. */
  panels: number;
  /** The board is Tuesday's: the seat counter, credit meter and AI badges are gone. */
  calm: boolean;
  /** The Claude chip is connected. */
  claude: boolean;
  /** Claude has finished the first item: its status is Done. */
  finished: boolean;
}

export const FOUNDER_INITIAL: FounderState = {
  seats: 10, credits: 100, panels: FOUNDER_DEMO.panels.length, calm: false, claude: false, finished: false,
};

/**
 * 0.5–2.0s the seats tick up and the credits drain, in turn; 2.7–3.1s the panels close, last first; 3.6s the board
 * calms; 4.3s Claude connects; 5.0s it finishes the first item.
 */
export const FOUNDER_STEPS: Step<FounderState>[] = [
  { at: 500, apply: (s) => ({ ...s, seats: 11 }) },
  { at: 800, apply: (s) => ({ ...s, credits: 70 }) },
  { at: 1100, apply: (s) => ({ ...s, seats: 12 }) },
  { at: 1400, apply: (s) => ({ ...s, credits: 40 }) },
  { at: 1700, apply: (s) => ({ ...s, seats: 15 }) },
  { at: 2000, apply: (s) => ({ ...s, credits: 10 }) },
  { at: 2700, apply: (s) => ({ ...s, panels: 2 }) },
  { at: 2900, apply: (s) => ({ ...s, panels: 1 }) },
  { at: 3100, apply: (s) => ({ ...s, panels: 0 }) },
  { at: 3600, apply: (s) => ({ ...s, calm: true }) },
  { at: 4300, apply: (s) => ({ ...s, claude: true }) },
  { at: 5000, apply: (s) => ({ ...s, finished: true }) },
];

/** A row's status as the board shows it: the first row is Done once Claude has finished it. */
export const statusOf = (row: number, s: FounderState): FounderStatus =>
  row === 0 && s.finished ? "Done" : FOUNDER_DEMO.rows[row]!.status;

/** Credits run low below a third: the meter turns from orange to red. */
export const creditsLow = (s: FounderState) => s.credits < 34;
