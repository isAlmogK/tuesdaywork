import type { SalesLabel } from "./sales-replies-logic";
import type { Step } from "./script";

/**
 * The Sales slider's third story (sales-answer-demo.tsx): Juniper Bakehouse open on its Emails tab, with Dana Reyes's
 * email in the thread. Maya's reply types into the reply box, Send reply is pressed, and the reply joins the thread
 * marked with the mailbox it was sent from. Beside the panel (from lg), the Sales pipeline board it was opened from.
 */
export const ANSWER_ITEM = { name: "Juniper Bakehouse", board: "Sales pipeline", group: "New replies" } as const;
export const ANSWER_MAILBOX = "maya@lumenstudio.test";
export const ANSWER_THREAD = {
  subject: "Recipes every shop can find",
  name: "Dana Reyes", email: "dana@juniperbakehouse.test", time: "26m", label: "hot" satisfies SalesLabel,
  reason: "Asks for pricing for 3 locations",
  body: "Hi Maya, this is timely. We just opened our third shop and the recipe binders are a mess. Could you send pricing for our three locations?",
} as const;
export const ANSWER_REPLY = "Hi Dana, congratulations on the third shop. For three locations it's $180 a month. Could we go through it on Thursday?";
export const ANSWER_SENDER = "Maya Okafor";

/** The board rows beside the panel, the open item first (lg only). */
export const ANSWER_BOARD = [
  { item: "Juniper Bakehouse", status: "Talking", color: "orange" },
  { item: "Brightlane Dental", status: "New reply", color: "blue" },
  { item: "Harbor & Pine Interiors", status: "New reply", color: "blue" },
] as const;

export interface AnswerState { focused: boolean; typed: number; pressed: boolean; sent: boolean }
export const ANSWER_INITIAL: AnswerState = { focused: false, typed: 0, pressed: false, sent: false };

const CHUNKS = 14;

/** 0.5s the reply box takes focus; the reply types from 0.9s in 14 chunks 0.17s apart; Send at 3.8s, sent at 4.0s. */
export const ANSWER_STEPS: Step<AnswerState>[] = [
  { at: 500, apply: (s) => ({ ...s, focused: true }) },
  ...Array.from({ length: CHUNKS }, (_, i) => ({
    at: 900 + (i + 1) * 170,
    apply: (s: AnswerState) => ({ ...s, typed: Math.ceil((ANSWER_REPLY.length * (i + 1)) / CHUNKS) }),
  })),
  { at: 3800, apply: (s) => ({ ...s, pressed: true }) },
  { at: 4000, apply: (s) => ({ ...s, pressed: false, focused: false, sent: true }) },
];

