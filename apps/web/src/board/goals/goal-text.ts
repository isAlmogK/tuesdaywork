import { goalBarPercent, goalCellText, goalStatusLabel, type GoalReading } from "@/columns/goal/value";
import type { GoalProgress } from "@/lib/types";

/** The share a goal should have reached by today, or null when it has no pace to keep (done, dropped, one item). */
function expectedShare(p: GoalProgress): number | null {
  return p.done || p.problem || p.kind === "item" || p.status === "dropped" ? null : p.expected;
}

/** The line under a goal's bar: "64%, should be 60% by now", or "64%"; null when there is no percent to show. */
export function paceText(p: GoalProgress | undefined): string | null {
  if (!p || p.problem || p.kind === "item" || p.ratio === null) return null;
  const percent = `${goalBarPercent(p.ratio)}%`;
  const expected = goalBarPercent(expectedShare(p));
  return expected > 0 ? `${percent}, should be ${expected}% by now` : percent;
}

/** Where the bar's notch sits (0 to 1): where the goal should be today. None at the very ends, where it says nothing. */
export function goalMark(p: GoalProgress | undefined): number | null {
  const at = p ? expectedShare(p) : null;
  return at !== null && at > 0.02 && at < 0.98 ? at : null;
}

/** The name of the first target not done yet, in order. */
export function nextTarget(targets: { id: string; name: string }[], isDone: (id: string) => boolean): string | null {
  return targets.find((t) => !isDone(t.id))?.name ?? null;
}

/** A goal's progress colour name (bar, chips): its status label's, or null for the neutral ink. */
export function progressColor(p: Pick<GoalProgress, "status"> | undefined): string | null {
  return goalStatusLabel(p?.status ?? null)?.color ?? null;
}

/** The cell's text as a card draws it: the figure large, what it is out of beside it. "320 / 500" is 320, "of 500". */
export function splitNumber(text: string): { figure: string; rest: string } {
  const at = / (?:\/|of) /.exec(text);
  return at ? { figure: text.slice(0, at.index), rest: `of ${text.slice(at.index + at[0].length)}` } : { figure: text, rest: "" };
}

/** A goal card's number: a dash while it isn't known, or when what it reads is gone. */
export function cardNumber(p: GoalReading | undefined): { figure: string; rest: string } {
  return p && !p.problem ? splitNumber(goalCellText(p)) : { figure: "–", rest: "" };
}
