import type { Step } from "./script";

/**
 * The automation tab's story (automation-demo.tsx): Launch checklist's status changes to Done, the rule moves it from
 * This week to Shipped, and Dana gets a notification.
 */
export const AUTOMATION_LABEL =
  "An automation rule: when Status changes to Done, move the item to Shipped and notify Dana. Launch checklist's status changes to Done, it moves from This week to Shipped, and Dana is notified.";
export const AUTOMATION_RULE = ["When", "Status", "changes to", "Done", ", move the item to", "Shipped", "and notify", "Dana"] as const;
export interface AutomationState { flipped: boolean; moved: boolean; notified: boolean }
export const AUTOMATION_INITIAL: AutomationState = { flipped: false, moved: false, notified: false };
export const AUTOMATION_STEPS: Step<AutomationState>[] = [
  { at: 800, apply: (s) => ({ ...s, flipped: true }) },
  { at: 1700, apply: (s) => ({ ...s, moved: true }) },
  { at: 2500, apply: (s) => ({ ...s, notified: true }) },
];
