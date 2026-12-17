/** The landing page's live mini board (status-demo.tsx): the statuses it cycles and its group's summary bar. */
export const DEMO_STATUSES = ["In Progress", "Done", "Stuck"] as const;
export type DemoStatus = (typeof DEMO_STATUSES)[number];

/** The label colour of each status, as on a real board (DESIGN.md: green, orange and red read as Done, In Progress, Stuck). */
export const DEMO_COLORS: Record<DemoStatus, "orange" | "green" | "red"> = { "In Progress": "orange", Done: "green", Stuck: "red" };

export const nextStatus = (s: DemoStatus): DemoStatus =>
  DEMO_STATUSES[(DEMO_STATUSES.indexOf(s) + 1) % DEMO_STATUSES.length]!;

/** The group's summary bar: each status's share, in DEMO_STATUSES order, skipping empty ones. */
export function summary(items: DemoStatus[]): { status: DemoStatus; share: number }[] {
  return DEMO_STATUSES.map((status) => ({ status, share: items.filter((s) => s === status).length / (items.length || 1) }))
    .filter((x) => x.share > 0);
}
