import type { Step } from "./script";

/**
 * The "Agent inside Tuesday" section's story (in-app-agent-demo.tsx): in a chat docked beside the Launch board you ask
 * the agent to plan next week. It replies with a three-line plan and Apply; on Apply three late due dates move into
 * next week and one item goes from Priya to Maya. After the story, Apply and Undo work on click.
 * Dates are ISO days (the demo's today is IN_APP_TODAY), shown as "Nov 24".
 */
export const IN_APP_TODAY = "2026-11-26";
export const IN_APP_NEXT_WEEK = { from: "2026-11-30", to: "2026-12-04" } as const;

export const IN_APP_ASK = "Plan next week: move what's late, and give Priya less";
export const IN_APP_INTRO = "Three items are late, and Priya has three this week. The plan:";
export const IN_APP_APPLY = "Apply";
export const IN_APP_UNDO = "Undo";
export const IN_APP_APPLIED = "Applied: 3 dates and 1 owner. Each change is in the activity log, with undo.";
export const IN_APP_UNDONE = "Undone: the dates and the owner are back.";
export const IN_APP_LABEL =
  "Inside Tuesday, you ask the agent in the chat beside the Launch board to plan next week: move what's late, and give Priya less. It replies with a three-line plan and an Apply button. On Apply, three late due dates move into next week and Record the onboarding video goes from Priya to Maya.";

export type InAppStatus = "In Progress" | "Done" | "Stuck";
export interface InAppRow {
  name: string; owner: string; due: string; status: InAppStatus;
  /** What the plan changes on this row, if anything. */
  plan?: { due?: string; owner?: string };
}

export const IN_APP_ROWS: readonly InAppRow[] = [
  { name: "Finalize pricing page copy", owner: "Priya", due: "2026-11-23", status: "In Progress", plan: { due: "2026-11-30" } },
  { name: "Load test the export service", owner: "Theo", due: "2026-11-24", status: "Stuck", plan: { due: "2026-12-01" } },
  { name: "Record the onboarding video", owner: "Priya", due: "2026-11-25", status: "In Progress", plan: { due: "2026-12-02", owner: "Maya" } },
  { name: "Press kit: screenshots and logos", owner: "Priya", due: "2026-12-03", status: "In Progress" },
  { name: "Write the launch post", owner: "Sam", due: "2026-12-04", status: "Done" },
];

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"] as const;
/** "2026-11-24" → "Nov 24". */
export const shortDate = (iso: string) => `${MONTHS[Number(iso.slice(5, 7)) - 1]} ${Number(iso.slice(8, 10))}`;

/** The row as the board shows it, before or after the plan is applied. */
export const rowAt = (row: InAppRow, applied: boolean) =>
  applied ? { ...row, due: row.plan?.due ?? row.due, owner: row.plan?.owner ?? row.owner } : row;

/** The plan's lines, one per row it changes: the item, and its new date (and owner). */
export const IN_APP_PLAN = IN_APP_ROWS.flatMap((r) =>
  r.plan ? [{ item: r.name, change: [r.plan.due && shortDate(r.plan.due), r.plan.owner && `${r.plan.owner} takes it`].filter(Boolean).join(", ") }] : [],
);

export interface InAppState {
  asked: boolean; replied: boolean; lines: number; offered: boolean; pressed: boolean; applied: boolean;
  /** Set once a person clicks Apply or Undo, so the note says what the click did. */
  clicked: boolean;
}
export const IN_APP_INITIAL: InAppState = { asked: false, replied: false, lines: 0, offered: false, pressed: false, applied: false, clicked: false };

/** 0.3s ask; 1.1s the reply; plan lines 0.35s apart from 1.5s; Apply at 2.7s, pressed at 3.7s, applied at 3.9s. */
export const IN_APP_STEPS: Step<InAppState>[] = [
  { at: 300, apply: (s) => ({ ...s, asked: true }) },
  { at: 1100, apply: (s) => ({ ...s, replied: true }) },
  ...IN_APP_PLAN.map((_, k) => ({ at: 1500 + k * 350, apply: (s: InAppState) => ({ ...s, lines: k + 1 }) })),
  { at: 2700, apply: (s) => ({ ...s, offered: true }) },
  { at: 3700, apply: (s) => ({ ...s, pressed: true }) },
  { at: 3900, apply: (s) => ({ ...s, pressed: false, applied: true }) },
];

/** A click on Apply (or Undo, once applied) after the story has played. */
export const toggleApply = (s: InAppState): InAppState => ({ ...s, applied: !s.applied, clicked: true });
