import type { SalesLabel } from "./sales-replies-logic";
import type { Step } from "./script";

/**
 * The Sales slider's second story (sales-lead-demo.tsx): Omar Haddad's Hot reply sits beside the Sales pipeline board.
 * The rule's sentence shows, then a new row for Brightlane Dental appears in New replies and fills in cell by cell:
 * the contact, their email, the campaign, the status and the owner. Then Maya, the owner, is notified.
 */
export const LEAD_REPLY = {
  name: "Omar Haddad", company: "Brightlane Dental", subject: "Front desk notes in one place", label: "hot" satisfies SalesLabel,
  reason: "Asks for a call on Thursday",
  body: "Maya, we've been looking for exactly this for our front desk team. Can we do a call on Thursday?",
} as const;

/**
 * The rule as the rule builder reads it (automations/options.ts), shortened: even parts are words, odd parts its blanks.
 * Engaged is the condition's value for the labels that need you.
 */
export const LEAD_RULE = [
  "When an email arrives from", "someone not on this board", ", and only if AI reads it as", "Engaged",
  ", create an item in", "New replies", "and notify", "Maya Okafor",
] as const;

export type LeadStatus = "New reply" | "Talking";
/** Status colours as on the seed's Sales pipeline board. */
export const LEAD_STATUS_COLORS: Record<LeadStatus, "blue" | "orange"> = { "New reply": "blue", Talking: "orange" };

export interface LeadRow { item: string; contact: string; email: string; campaign: string; status: LeadStatus; owner: string }

/** The rows already in New replies. */
export const LEAD_ROWS: readonly LeadRow[] = [
  { item: "Juniper Bakehouse", contact: "Dana Reyes", email: "dana@juniperbakehouse.test", campaign: "Multi-site shops", status: "Talking", owner: "Maya Okafor" },
  { item: "Harbor & Pine Interiors", contact: "Lena Park", email: "lena@harborpine.test", campaign: "Studios", status: "New reply", owner: "Sam Delgado" },
];

/** The row the rule makes. */
export const LEAD_NEW: LeadRow = {
  item: "Brightlane Dental", contact: "Omar Haddad", email: "omar@brightlanedental.test", campaign: "Clinics", status: "New reply", owner: "Maya Okafor",
};

/** The new row's cells in the order they fill in, after the item's name. */
export const LEAD_CELLS = ["contact", "email", "campaign", "status", "owner"] as const satisfies readonly (keyof LeadRow)[];
export type LeadCell = (typeof LEAD_CELLS)[number];

export const LEAD_NOTICE = `New lead: ${LEAD_NEW.item} replied. ${LEAD_REPLY.reason}.`;

export interface LeadState { rule: boolean; row: boolean; filled: number; notified: boolean }
export const LEAD_INITIAL: LeadState = { rule: false, row: false, filled: 0, notified: false };

/** 0.3s the rule; 1.3s the row with its name; a cell every 0.45s from 1.8s; the notification at 4.4s. */
export const LEAD_STEPS: Step<LeadState>[] = [
  { at: 300, apply: (s) => ({ ...s, rule: true }) },
  { at: 1300, apply: (s) => ({ ...s, row: true }) },
  ...LEAD_CELLS.map((_, k) => ({ at: 1800 + k * 450, apply: (s: LeadState) => ({ ...s, filled: k + 1 }) })),
  { at: 4400, apply: (s) => ({ ...s, notified: true }) },
];

/** Whether a cell of the new row has filled in yet. */
export const isFilled = (s: LeadState, cell: LeadCell) => LEAD_CELLS.indexOf(cell) < s.filled;
