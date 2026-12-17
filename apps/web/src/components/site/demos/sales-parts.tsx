import { labelStyle } from "@/columns/shared/label-colors";
import { cn } from "@/lib/utils";
import { SALES_LABELS, type SalesLabel } from "./sales-replies-logic";

/** What the Sales demos take from the slider: the step's description, when to play, and a call when they're done. */
export interface SalesDemoProps { label: string; cue: number | null; onDone?: (cue: number) => void }

/** Each demo's frame height: the slider's stage sets it per breakpoint. */
export const SALES_DEMO_H = "var(--sales-stage-h)";

/** Everything is always laid out; what hasn't happened yet is only transparent, so nothing shifts (as in the other demos). */
export const enter = (shown: boolean) =>
  cn("transition-[opacity,transform] duration-[250ms]", shown ? "translate-y-0 opacity-100" : "translate-y-1 opacity-0");

/** A reply's label as the app's LabelChip draws it (inbox/reply-label.tsx). */
export function Chip({ label, className }: { label: SalesLabel; className?: string }) {
  return (
    <span
      className={cn("inline-flex h-5 shrink-0 items-center rounded-sm px-1.5 text-xs font-medium whitespace-nowrap", className)}
      style={labelStyle(SALES_LABELS[label].color)}
    >
      {SALES_LABELS[label].name}
    </span>
  );
}

/** "Dana Reyes" → "DR", in a round avatar as on the Replies list. */
export function Initials({ name, className }: { name: string; className?: string }) {
  const letters = name.split(" ").map((w) => w[0]).join("").slice(0, 2);
  return (
    <span aria-hidden className={cn("flex size-7 shrink-0 items-center justify-center rounded-full border text-[0.6875rem] font-medium text-muted-foreground", className)}>
      {letters}
    </span>
  );
}
