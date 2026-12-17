import { type DemoStatus, nextStatus } from "../status-demo-logic";
import type { Step } from "./script";

/** The hero's story (hero-board.tsx): Claude adds five launch tasks to a Launch board and their statuses fill in. */
export type HeroStatus = DemoStatus | "To Do";
export interface HeroRow { name: string; owner: string; due: string; typed: number; status: HeroStatus }
export interface HeroBoard { prompt: boolean; rows: HeroRow[] }

export const HERO_PROMPT = "Add the launch tasks from my notes";
export const HERO_ROWS: Omit<HeroRow, "typed" | "status">[] = [
  { name: "Load test the export service", owner: "Theo", due: "Nov 26" },
  { name: "Finalize pricing page copy", owner: "Sam", due: "Nov 27" },
  { name: "Record the onboarding video", owner: "Priya", due: "Nov 28" },
  { name: "Press kit: screenshots and logos", owner: "Maya", due: "Dec 1" },
  { name: "Write the launch post", owner: "Sam", due: "Dec 2" },
];
const END_STATUS: HeroStatus[] = ["In Progress", "Done", "In Progress", "To Do", "To Do"];

export const HERO_INITIAL: HeroBoard = { prompt: false, rows: HERO_ROWS.map((r) => ({ ...r, typed: 0, status: "To Do" })) };

const setRow = (b: HeroBoard, i: number, patch: Partial<HeroRow>): HeroBoard =>
  ({ ...b, rows: b.rows.map((r, j) => (j === i ? { ...r, ...patch } : r)) });

/** 0.3s prompt; rows type from 1.0s, 0.9s apart (each in 4 chunks); statuses land from 5.6s. */
export const HERO_STEPS: Step<HeroBoard>[] = [
  { at: 300, apply: (b) => ({ ...b, prompt: true }) },
  ...HERO_ROWS.flatMap((row, i) => [1, 2, 3, 4].map((k) => ({
    at: 1000 + i * 900 + k * 150,
    apply: (b: HeroBoard) => setRow(b, i, { typed: Math.ceil((row.name.length * k) / 4) }),
  }))),
  ...END_STATUS.flatMap((status, i) => (status === "To Do" ? [] : [{ at: 5600 + i * 400, apply: (b: HeroBoard) => setRow(b, i, { status }) }])),
];

/** A click on a status cell once the story has played: To Do goes to In Progress, then the usual cycle. */
export function cycleRow(b: HeroBoard, i: number): HeroBoard {
  const cur = b.rows[i]!.status;
  return setRow(b, i, { status: cur === "To Do" ? "In Progress" : nextStatus(cur) });
}
