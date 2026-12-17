import type { Step } from "./script";

/** The kanban tab's story (kanban-demo.tsx): Write the launch post moves from In Progress to Done. */
export const KANBAN_LABEL =
  "A kanban view of the Launch board: Write the launch post moves from In Progress to Done, and the lane counts change from 3 and 2 to 2 and 3.";
export type Lane = "In Progress" | "Done";
export const KANBAN_CARDS = {
  "In Progress": ["Record the onboarding video", "Load test the export service"],
  Done: ["Finalize pricing page copy", "Press kit"],
} as const;
export const MOVING = "Write the launch post";
export interface KanbanState { lane: Lane }
export const KANBAN_INITIAL: KanbanState = { lane: "In Progress" };
export const KANBAN_STEPS: Step<KanbanState>[] = [{ at: 900, apply: () => ({ lane: "Done" }) }];
export function laneCounts(s: KanbanState): Record<Lane, number> {
  return {
    "In Progress": KANBAN_CARDS["In Progress"].length + (s.lane === "In Progress" ? 1 : 0),
    Done: KANBAN_CARDS.Done.length + (s.lane === "Done" ? 1 : 0),
  };
}
