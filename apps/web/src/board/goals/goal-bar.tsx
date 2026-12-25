import { solidColor } from "@/columns/shared/label-colors";
import { goalBarPercent } from "@/columns/goal/value";

/**
 * A goal's progress as a 6px bar on a `muted` track. `color` is a label colour name; without one the fill is the page's
 * ink. `mark` (0 to 1) is a 2px notch where the goal should be today.
 */
export function GoalBar({ label, ratio, color, mark = null }: { label: string; ratio: number | null; color: string | null; mark?: number | null }) {
  const percent = goalBarPercent(ratio);
  return (
    <div role="progressbar" aria-label={label} aria-valuemin={0} aria-valuemax={100} aria-valuenow={ratio === null ? undefined : percent} aria-valuetext={ratio === null ? "No progress to show" : undefined} className="relative h-1.5 w-full rounded-[3px] bg-muted">
      <div className="h-full rounded-[3px]" style={{ width: `${percent}%`, backgroundColor: color ? solidColor(color) : "var(--foreground)" }} />
      {mark === null ? null : <span aria-hidden className="absolute -inset-y-1 w-0.5 -translate-x-1/2 rounded-full bg-foreground" style={{ left: `${mark * 100}%` }} />}
    </div>
  );
}
