import type { StatusSummary } from "@/lib/types";

export interface Segment { key: string; color: string; share: number }

/** The status bar's parts: labels with items, in label order, then items without a status in gray. Null when there is
 *  nothing to draw (no Status column, or no items). */
export function statusSegments(status: StatusSummary | null): Segment[] | null {
  if (!status) return null;
  const total = status.labels.reduce((sum, l) => sum + l.count, 0) + status.none;
  if (total === 0) return null;
  const parts = status.labels.filter((l) => l.count > 0).map((l) => ({ key: l.id, color: l.color, share: l.count / total }));
  if (status.none > 0) parts.push({ key: "none", color: "gray", share: status.none / total });
  return parts;
}

/** "Status: 4 Done, 2 In Progress, 3 without status": the bar's accessible name and tooltip. */
export function statusText(status: StatusSummary): string {
  const parts = status.labels.filter((l) => l.count > 0).map((l) => `${l.count} ${l.name}`);
  if (status.none > 0) parts.push(`${status.none} without status`);
  return `Status: ${parts.join(", ")}`;
}
