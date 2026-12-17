import { compareSortKeys, type SortKey } from "@/columns/shared/compare";
import type { Item } from "@/lib/types";

export interface SortKeyFn { dir: "asc" | "desc"; keyOf(item: Item): SortKey }

/** Sorts by each key in turn; empty keys always go last, and ties keep the board order (position). */
export function makeMultiComparator(keys: SortKeyFn[]) {
  const caches = keys.map(() => new Map<string, SortKey>());
  const key = (index: number, item: Item): SortKey => {
    const cache = caches[index]!;
    if (!cache.has(item.id)) cache.set(item.id, keys[index]!.keyOf(item));
    return cache.get(item.id) ?? null;
  };
  return (a: Item, b: Item): number => {
    for (let i = 0; i < keys.length; i++) {
      const ka = key(i, a);
      const kb = key(i, b);
      const order = ka === null || kb === null ? compareSortKeys(ka, kb) : keys[i]!.dir === "asc" ? compareSortKeys(ka, kb) : -compareSortKeys(ka, kb);
      if (order) return order;
    }
    return a.position - b.position;
  };
}

export function makeComparator(dir: "asc" | "desc", keyOf: (item: Item) => SortKey) {
  return makeMultiComparator([{ dir, keyOf }]);
}
