// The team's workspace order in the sidebar: by position, then the older one. A move takes the midpoint between its
// new neighbours, as boards and folders do (sidebar-order.ts); when they tie, every workspace renumbers 1, 2, 3.

export interface OrderedWorkspace { id: string; position: number; createdAt: string }
/** The moved workspace's new position; renumber lists the others whose position changes too. */
export interface WorkspacePlan { position: number; renumber: { id: string; position: number }[] }

function compare(a: OrderedWorkspace, b: OrderedWorkspace): number {
  if (a.position !== b.position) return a.position - b.position;
  return a.createdAt < b.createdAt ? -1 : a.createdAt > b.createdAt ? 1 : 0;
}

export function sortWorkspaces<T extends OrderedWorkspace>(list: T[]): T[] {
  return [...list].sort(compare);
}

/** Dropping `draggedId` before or after `targetId`. Null when nothing moves. */
export function planWorkspaceDrop(list: OrderedWorkspace[], draggedId: string, targetId: string, zone: "before" | "after"): WorkspacePlan | null {
  const all = sortWorkspaces(list);
  const dragged = all.find((w) => w.id === draggedId);
  if (!dragged || draggedId === targetId) return null;
  const rest = all.filter((w) => w.id !== draggedId);
  const index = rest.findIndex((w) => w.id === targetId);
  if (index < 0) return null;
  const at = index + (zone === "after" ? 1 : 0);
  if (all.indexOf(dragged) === at) return null;
  const before = rest[at - 1];
  const after = rest[at];
  if (!before) return { position: after!.position - 1, renumber: [] };
  if (!after) return { position: before.position + 1, renumber: [] };
  const mid = (before.position + after.position) / 2;
  if (mid > before.position && mid < after.position) return { position: mid, renumber: [] };
  const order = [...rest.slice(0, at), dragged, ...rest.slice(at)];
  return {
    position: at + 1,
    renumber: order.flatMap((w, i) => (w.id === draggedId || w.position === i + 1 ? [] : [{ id: w.id, position: i + 1 }])),
  };
}

/** Move up (-1) or down (1) past the neighbour; null at the ends. */
export function planWorkspaceStep(list: OrderedWorkspace[], id: string, dir: -1 | 1): WorkspacePlan | null {
  const all = sortWorkspaces(list);
  const next = all[all.findIndex((w) => w.id === id) + dir];
  return next ? planWorkspaceDrop(list, id, next.id, dir < 0 ? "before" : "after") : null;
}

/** The list after the plan, in its new order, for the optimistic sidebar. */
export function applyWorkspacePlan<T extends OrderedWorkspace>(list: T[], id: string, plan: WorkspacePlan): T[] {
  const renumbered = new Map(plan.renumber.map((r) => [r.id, r.position]));
  return sortWorkspaces(list.map((w) => (w.id === id ? { ...w, position: plan.position } : { ...w, position: renumbered.get(w.id) ?? w.position })));
}
