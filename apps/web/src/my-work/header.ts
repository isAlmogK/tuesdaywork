import type { GroupBy, MyWork } from "./types";

/** "Plan my day" until today has a plan; "Shut down" after that, after shutting down, and after 15:00 local either way. */
export function showShutdown(work: Pick<MyWork, "timeZone" | "plan">, now: Date = new Date()): boolean {
  const hour = Number(new Intl.DateTimeFormat("en-US", { hour: "2-digit", hourCycle: "h23", timeZone: work.timeZone }).format(now));
  return work.plan.plannedAt !== null || work.plan.shutdownAt !== null || hour >= 15;
}

/** The header's "N due today": the items in the Today section. */
export function dueTodayCount(work: Pick<MyWork, "buckets">): number {
  return work.buckets.find((b) => b.key === "today")?.itemIds.length ?? 0;
}

/** The View menu's label: "View: Date", or just "View" when the grouping isn't one of the options. */
export function viewLabel(groupBy: GroupBy, options: { value: GroupBy; label: string }[]): string {
  const option = options.find((o) => o.value === groupBy);
  return option ? `View: ${option.label}` : "View";
}
