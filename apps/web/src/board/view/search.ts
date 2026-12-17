import type { Item } from "@/lib/types";

/** Item names contain the query (any case). A subitem that matches keeps its parent visible. */
export function matchesSearch(item: Item, subitems: Item[], query: string): boolean {
  const q = query.trim().toLowerCase();
  if (!q) return true;
  return item.name.toLowerCase().includes(q) || subitems.some((s) => s.name.toLowerCase().includes(q));
}
