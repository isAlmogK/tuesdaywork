import { cn } from "@/lib/utils";
import { MARK_CELLS, MARK_GRID, MARK_RADIUS } from "./mark-shape";

/**
 * The Tuesday mark: an ink square with a T made of two cells, a header bar over a column, like a board's first row.
 * The app's sidebar shows the team's name rather than a mark, so this is the only one. Decorative: pair it with the name.
 * The geometry is in mark-shape.ts, shared with the icons and share cards.
 */
export function Mark({ className }: { className?: string }) {
  return (
    <svg viewBox={`0 0 ${MARK_GRID} ${MARK_GRID}`} aria-hidden="true" focusable="false" className={cn("size-6 shrink-0", className)}>
      <rect width={MARK_GRID} height={MARK_GRID} rx={MARK_RADIUS} fill="currentColor" />
      {MARK_CELLS.map((c) => <rect key={`${c.x},${c.y}`} {...c} fill="var(--background)" />)}
    </svg>
  );
}

/** The mark and the name, as the nav and footer show them. */
export function Logo({ className }: { className?: string }) {
  return (
    <span className={cn("inline-flex items-center gap-2 text-[1.0625rem] font-semibold tracking-[-0.01em] text-foreground", className)}>
      <Mark />
      Tuesday
    </span>
  );
}
