import { isPriorityLike } from "@/columns/shared/priority-like";
import type { Column } from "@/lib/types";

/** What a phone's list row shows after the name: the board's date and its status, when it has them. */
export function listFields(columns: Column[]): { status?: Column; date?: Column } {
  const ordered = [...columns].sort((a, b) => a.position - b.position);
  const status = ordered.find((c) => c.type === "status" && !isPriorityLike(c));
  const date = ordered.find((c) => c.type === "date") ?? ordered.find((c) => c.type === "timeline");
  return { ...(status ? { status } : {}), ...(date ? { date } : {}) };
}
