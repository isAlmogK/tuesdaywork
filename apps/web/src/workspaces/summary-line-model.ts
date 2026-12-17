import type { WorkspaceOverview } from "@/lib/types";

export interface SummaryLine {
  /** Done share of the items on boards with a Status column, rounded; null when no board has one. */
  donePercent: number | null;
  /** The bar's fills as shares of those items; null with donePercent. */
  bar: { done: number; stuck: number } | null;
  /** The rest of the sentence; `alarm` parts are drawn in the overdue red. Zero counts are left out. */
  parts: { text: string; alarm: boolean }[];
  /** The bar's accessible name: "64% done, 3 stuck". */
  label: string | null;
}

const plural = (n: number, word: string) => `${n} ${word}${n === 1 ? "" : "s"}`;

/** "64% done · 128 items in 6 boards · 7 overdue · 12 due this week · 3 stuck". */
export function summaryLine(s: WorkspaceOverview["summary"]): SummaryLine {
  const parts: SummaryLine["parts"] = [{ text: `${plural(s.items, "item")} in ${plural(s.boards, "board")}`, alarm: false }];
  if (s.overdue > 0) parts.push({ text: `${s.overdue} overdue`, alarm: true });
  if (s.dueThisWeek > 0) parts.push({ text: `${s.dueThisWeek} due this week`, alarm: false });
  if (s.stuck > 0) parts.push({ text: `${s.stuck} stuck`, alarm: true });
  if (s.withStatus === 0) return { donePercent: null, bar: null, parts, label: null };
  const donePercent = Math.round((s.done / s.withStatus) * 100);
  return {
    donePercent,
    bar: { done: s.done / s.withStatus, stuck: s.stuck / s.withStatus },
    parts,
    label: s.stuck > 0 ? `${donePercent}% done, ${s.stuck} stuck` : `${donePercent}% done`,
  };
}
