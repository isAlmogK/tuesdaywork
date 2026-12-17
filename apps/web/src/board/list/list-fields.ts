import { isPriorityLike } from "@/columns/shared/priority-like";
import type { Column } from "@/lib/types";

/** What a phone's list row shows under the name: the board's status, its date and its people, when it has them. */
export function listFields(columns: Column[]): { status?: Column; date?: Column; people?: Column } {
  const ordered = [...columns].sort((a, b) => a.position - b.position);
  const status = ordered.find((c) => c.type === "status" && !isPriorityLike(c));
  const date = ordered.find((c) => c.type === "date") ?? ordered.find((c) => c.type === "timeline");
  const people = ordered.find((c) => c.type === "people");
  return { ...(status ? { status } : {}), ...(date ? { date } : {}), ...(people ? { people } : {}) };
}
