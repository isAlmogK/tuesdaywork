// packages/core/src/my-work/score.ts
import { focusTier } from "../my-work-merge.ts";
import { daysBetween, shortDay } from "./days.ts";

export interface Signals {
  date: string | null;
  /** The start of the range the date came from (a Timeline or a range rollup), else null. */
  start: string | null;
  priorityRank: number | null;
  priorityName: string | null;
  /** ISO time of the newest "assigned" notification for this user and item. */
  assignedAt: string | null;
  unreadMention: boolean;
  snoozeEndedToday: boolean;
}

const OVERDUE_CAP = 150;

export function scoreItem(s: Signals, today: string, now: Date): { score: number; reasons: string[] } {
  const parts: { points: number; reason: string }[] = [];
  if (s.start && s.date && s.start <= today && s.date > today) {
    parts.push({ points: 30, reason: `In progress, ends ${shortDay(s.date)}` });
  } else if (s.date) {
    const late = daysBetween(s.date, today);
    if (late > 0) parts.push({ points: Math.min(40 + 5 * late, OVERDUE_CAP), reason: late === 1 ? "1 day overdue" : `${late} days overdue` });
    else if (late === 0) parts.push({ points: 35, reason: "Due today" });
    else if (late === -1) parts.push({ points: 20, reason: "Due tomorrow" });
  }
  if (s.priorityRank !== null && s.priorityRank <= 3) {
    parts.push({ points: [25, 15, 5][s.priorityRank - 1]!, reason: `${s.priorityName ?? "High"} priority` });
  }
  if (s.assignedAt && now.getTime() - new Date(s.assignedAt).getTime() < 86_400_000) parts.push({ points: 15, reason: "Newly assigned" });
  if (s.unreadMention) parts.push({ points: 15, reason: "You were mentioned" });
  if (s.snoozeEndedToday) parts.push({ points: 30, reason: "Back from snooze" });
  const score = parts.reduce((sum, p) => sum + p.points, 0);
  const reasons = [...parts].sort((a, b) => b.points - a.points).slice(0, 2).map((p) => p.reason);
  return { score, reasons };
}

const MAX = 7;

export interface FocusCandidate { id: string; score: number; date: string | null; dateStart: string | null; parentId: string | null }

/** Up to 7 ids: due today, then running today (focusTier), each by score; the input order breaks ties.
 *  Nothing else, and no fill. A parent gives way to its own subitems that qualify, so the same work doesn't show twice. */
export function pickFocus(all: FocusCandidate[], today: string): string[] {
  const ranked = all
    .map((c, i) => ({ c, i, tier: focusTier(c, today) }))
    .filter((x) => x.tier < 2);
  const parentsOfCandidates = new Set(ranked.map((x) => x.c.parentId).filter((id): id is string => id !== null));
  return ranked
    .filter((x) => !parentsOfCandidates.has(x.c.id))
    .sort((a, b) => a.tier - b.tier || b.c.score - a.c.score || a.i - b.i)
    .slice(0, MAX)
    .map((x) => x.c.id);
}
