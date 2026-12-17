export type SortKey = string | number | null;

// One shared collator: localeCompare with options builds a new one on every call, which dominates large sorts.
const collator = new Intl.Collator(undefined, { numeric: true, sensitivity: "base" });

/** Numbers compare numerically, text naturally ("item 2" before "item 10"); null sorts last. */
export function compareSortKeys(a: SortKey, b: SortKey): number {
  if (a === null && b === null) return 0;
  if (a === null) return 1;
  if (b === null) return -1;
  if (typeof a === "number" && typeof b === "number") return a - b;
  return collator.compare(String(a), String(b));
}

export function textKey(value: unknown): SortKey {
  return typeof value === "string" && value.trim() ? value.trim().toLowerCase() : null;
}

export function numberKey(value: unknown): SortKey {
  return typeof value === "number" && Number.isFinite(value) ? value : null;
}
