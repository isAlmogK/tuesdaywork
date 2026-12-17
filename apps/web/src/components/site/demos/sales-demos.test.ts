import { isEngaged, REPLY_LABEL_NAMES } from "@tuesday/core/automation-text";
import { expect, test } from "vitest";
import { labelChipColor } from "@/inbox/replies-format";
import { SECTIONS } from "../content";
import { ANSWER_INITIAL, ANSWER_REPLY, ANSWER_STEPS, ANSWER_THREAD } from "./sales-answer-logic";
import { isFilled, LEAD_CELLS, LEAD_INITIAL, LEAD_NEW, LEAD_REPLY, LEAD_ROWS, LEAD_STEPS } from "./sales-lead-logic";
import {
  needsYouCount, REPLIES, REPLIES_INITIAL, REPLIES_STEPS, rowsOf, SALES_LABELS, type SalesLabel, waitsOnYou,
} from "./sales-replies-logic";
import { finalState, lengthOf, stateAt, type Step } from "./script";

/** The first time (in 50ms ticks) a state matches. */
function when<S>(initial: S, steps: readonly Step<S>[], pred: (s: S) => boolean): number {
  for (let ms = 0; ms <= 10_000; ms += 50) if (pred(stateAt(initial, steps, ms))) return ms;
  throw new Error("never");
}
const inOrder = (times: number[]) => {
  expect([...times].sort((a, b) => a - b)).toEqual(times);
  expect(new Set(times).size).toBe(times.length);
};

test("each Sales demo plays for about 4 to 6 seconds", () => {
  for (const steps of [REPLIES_STEPS, LEAD_STEPS, ANSWER_STEPS] as Step<unknown>[][]) {
    expect(lengthOf(steps)).toBeGreaterThanOrEqual(3800);
    expect(lengthOf(steps)).toBeLessThanOrEqual(6000);
  }
});

test("the demos' labels are the app's: the same names, chip colours and Needs you", () => {
  for (const [label, chip] of Object.entries(SALES_LABELS) as [SalesLabel, { name: string; color: string }][]) {
    expect(chip.name, label).toBe(REPLY_LABEL_NAMES[label]);
    expect(chip.color, label).toBe(labelChipColor(label));
    expect(waitsOnYou(label), label).toBe(isEngaged(label));
  }
});

test("replies arrive one after another, each read before the next, and the list sorts last", () => {
  const times = REPLIES.flatMap((_, i) => [
    when(REPLIES_INITIAL, REPLIES_STEPS, (s) => s.arrived > i),
    when(REPLIES_INITIAL, REPLIES_STEPS, (s) => s.labelled > i),
  ]);
  inOrder([...times, when(REPLIES_INITIAL, REPLIES_STEPS, (s) => s.sorted)]);
  expect(finalState(REPLIES_INITIAL, REPLIES_STEPS)).toEqual({ arrived: 4, labelled: 4, sorted: true });
});

test("the newest reply is on top until the sort, then the ones that need you are", () => {
  const byRow = (rows: number[]) => rows.map((_, i) => REPLIES[rows.indexOf(i)]!.name);
  const before = stateAt(REPLIES_INITIAL, REPLIES_STEPS, 4500);
  expect(byRow(rowsOf(before))).toEqual(["Dana Reyes", "Paul Grant", "Lena Park", "Sara Lind"]);
  const after = finalState(REPLIES_INITIAL, REPLIES_STEPS);
  expect(byRow(rowsOf(after))).toEqual(["Dana Reyes", "Lena Park", "Paul Grant", "Sara Lind"]);
  for (const [row, i] of rowsOf(after).map((r, i) => [r, i] as const)) expect(waitsOnYou(REPLIES[i]!.label)).toBe(row < 2);
  // Every row is used once, and a reply that hasn't arrived waits in the top row.
  expect([...rowsOf(after)].sort()).toEqual([0, 1, 2, 3]);
  expect(rowsOf(REPLIES_INITIAL)).toEqual([0, 0, 0, 0]);
  expect(needsYouCount(REPLIES_INITIAL)).toBe(0);
  expect(needsYouCount(after)).toBe(2);
});

test("the lead demo shows the rule, then the row, then each cell in turn, then the notification", () => {
  inOrder([
    when(LEAD_INITIAL, LEAD_STEPS, (s) => s.rule),
    when(LEAD_INITIAL, LEAD_STEPS, (s) => s.row),
    ...LEAD_CELLS.map((c) => when(LEAD_INITIAL, LEAD_STEPS, (s) => isFilled(s, c))),
    when(LEAD_INITIAL, LEAD_STEPS, (s) => s.notified),
  ]);
  const end = finalState(LEAD_INITIAL, LEAD_STEPS);
  expect(LEAD_CELLS.every((c) => isFilled(end, c))).toBe(true);
  expect(end).toMatchObject({ rule: true, row: true, notified: true });
  // The row is the reply's sender, and the reply needs you (the rule only acts on Engaged replies).
  expect([LEAD_NEW.item, LEAD_NEW.contact]).toEqual([LEAD_REPLY.company, LEAD_REPLY.name]);
  expect(waitsOnYou(LEAD_REPLY.label)).toBe(true);
  expect(LEAD_ROWS.map((r) => r.item)).not.toContain(LEAD_NEW.item);
});

test("the answer demo types the whole reply before Send, and the reply joins the thread after it", () => {
  const typed = when(ANSWER_INITIAL, ANSWER_STEPS, (s) => s.typed === ANSWER_REPLY.length);
  const pressed = when(ANSWER_INITIAL, ANSWER_STEPS, (s) => s.pressed);
  const sent = when(ANSWER_INITIAL, ANSWER_STEPS, (s) => s.sent);
  inOrder([when(ANSWER_INITIAL, ANSWER_STEPS, (s) => s.focused), when(ANSWER_INITIAL, ANSWER_STEPS, (s) => s.typed > 0), typed, pressed, sent]);
  // It types forward only.
  let last = 0;
  for (let ms = 0; ms <= 5000; ms += 50) {
    const s = stateAt(ANSWER_INITIAL, ANSWER_STEPS, ms);
    expect(s.typed).toBeGreaterThanOrEqual(last);
    last = s.typed;
  }
  const end = finalState(ANSWER_INITIAL, ANSWER_STEPS);
  expect(end).toEqual({ focused: false, typed: ANSWER_REPLY.length, pressed: false, sent: true });
});

test("the demos tell one story: the same people, reasons and labels across the three", () => {
  const dana = REPLIES.find((r) => r.name === ANSWER_THREAD.name)!;
  expect([dana.company, dana.subject, dana.reason, dana.label]).toEqual(["Juniper Bakehouse", ANSWER_THREAD.subject, ANSWER_THREAD.reason, ANSWER_THREAD.label]);
  expect(LEAD_ROWS.map((r) => r.contact)).toContain(ANSWER_THREAD.name);
});

test("each step's description names the people its demo shows", () => {
  const [replies, lead, answer] = SECTIONS.sales.steps;
  for (const r of REPLIES) expect(replies!.alt, r.name).toContain(r.name);
  for (const name of [LEAD_REPLY.name, LEAD_NEW.item]) expect(lead!.alt, name).toContain(name);
  for (const name of [ANSWER_THREAD.name, "Juniper Bakehouse", "maya@lumenstudio.test"]) expect(answer!.alt, name).toContain(name);
});
