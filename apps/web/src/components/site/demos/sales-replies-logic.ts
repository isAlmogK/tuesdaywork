import type { Step } from "./script";

/**
 * The Sales slider's first story (sales-replies-demo.tsx): four replies to Maya's outreach arrive in her Replies list,
 * newest on top. Each comes in unread, showing the start of the email, then gets its label and the reason for it. Once
 * all four are read, the two that need an answer move above the two that don't. People and companies are the demo
 * seed's (scripts/seed-demo.ts), as in the captures.
 */

/** The labels the Sales demos show, named and coloured as the app's chips are (inbox/replies-format.ts; the test checks). */
export const SALES_LABELS = {
  hot: { name: "Hot", color: "red" },
  question: { name: "Question", color: "blue" },
  not_interested: { name: "Not interested", color: "gray" },
  out_of_office: { name: "Out of office", color: "gray" },
} as const;
export type SalesLabel = keyof typeof SALES_LABELS;

/** The product's Needs you, for these labels: Hot and Question wait on you, the others don't. */
export const waitsOnYou = (label: SalesLabel) => label === "hot" || label === "question";

export interface SalesReply {
  name: string; company: string; time: string; subject: string; preview: string; label: SalesLabel; reason: string;
}

/** In the order they arrive. */
export const REPLIES: readonly SalesReply[] = [
  {
    name: "Sara Lind", company: "Northgate Law", time: "9:02 AM", subject: "Case notes the whole office can find",
    preview: "I'm out of the office until 5 January with limited access to email.", label: "out_of_office", reason: "Away until 5 January",
  },
  {
    name: "Lena Park", company: "Harbor & Pine Interiors", time: "9:06 AM", subject: "Site visit notes, even offline",
    preview: "Hi Maya, Quick question before I pass this on: do notes work offline?", label: "question", reason: "Asks whether notes work offline on site visits",
  },
  {
    name: "Paul Grant", company: "Ashford Hotels", time: "9:11 AM", subject: "Housekeeping notes in one place",
    preview: "Thanks, but we rolled out another notes app across our hotels last spring.", label: "not_interested", reason: "Already uses another notes app",
  },
  {
    name: "Dana Reyes", company: "Juniper Bakehouse", time: "9:15 AM", subject: "Recipes every shop can find",
    preview: "Hi Maya, This is timely. We just opened our third shop and the recipe binders are a mess.", label: "hot", reason: "Asks for pricing for 3 locations",
  },
];

export const REPLIES_MAILBOX = "maya@lumenstudio.test";

export interface RepliesState {
  /** How many replies have arrived, and how many of those have been read. */
  arrived: number; labelled: number;
  /** The ones that need you have moved to the top. */
  sorted: boolean;
}
export const REPLIES_INITIAL: RepliesState = { arrived: 0, labelled: 0, sorted: false };

/** A reply every second from 0.3s, each read 0.55s after it arrives; the list sorts at 4.6s. */
export const REPLIES_STEPS: Step<RepliesState>[] = [
  ...REPLIES.flatMap((_, i) => [
    { at: 300 + i * 1000, apply: (s: RepliesState) => ({ ...s, arrived: i + 1 }) },
    { at: 850 + i * 1000, apply: (s: RepliesState) => ({ ...s, labelled: i + 1 }) },
  ]),
  { at: 4600, apply: (s) => ({ ...s, sorted: true }) },
];

/**
 * Each reply's row in the list, top first, by its index in REPLIES. Before the sort the newest is on top (a reply that
 * hasn't arrived waits, hidden, in the top row); after it the ones that wait on you come first, newest first in each part.
 */
export function rowsOf(s: RepliesState): number[] {
  const arrived = REPLIES.map((_, i) => i).filter((i) => i < s.arrived).reverse();
  const order = s.sorted
    ? [...arrived.filter((i) => waitsOnYou(REPLIES[i]!.label)), ...arrived.filter((i) => !waitsOnYou(REPLIES[i]!.label))]
    : arrived;
  return REPLIES.map((_, i) => Math.max(0, order.indexOf(i)));
}

/** The count beside Needs you: replies read so far that wait on you. */
export const needsYouCount = (s: RepliesState) => REPLIES.slice(0, s.labelled).filter((r) => waitsOnYou(r.label)).length;
