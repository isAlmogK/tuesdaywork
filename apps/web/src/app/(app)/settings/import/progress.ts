export const percent = (done: number, total: number) => (total <= 0 ? 0 : Math.min(100, Math.round((done / total) * 100)));

export const plural = (n: number, word: string) => `${n.toLocaleString("en-US")} ${word}${n === 1 ? "" : "s"}`;

export function countsLine(counts: { items: number; subitems: number }, groups: number): string {
  const subitems = counts.subitems ? ` and ${plural(counts.subitems, "subitem")}` : "";
  return `${plural(counts.items, "item")}${subitems} in ${plural(groups, "group")}`;
}

export const PREVIEW_LIST_MAX = 20;

/** The first `max` entries, and how many more there are. */
export function capList<T>(list: readonly T[], max = PREVIEW_LIST_MAX): { shown: T[]; more: number } {
  return { shown: list.slice(0, max), more: Math.max(0, list.length - max) };
}

export const moreLine = (more: number) => `…and ${more.toLocaleString("en-US")} more`;

/** Up to `max` entries joined with `sep`, then "…and N more". */
export function joinCapped(list: readonly string[], sep: string, max = PREVIEW_LIST_MAX): string {
  const { shown, more } = capList(list, max);
  return more ? [...shown, moreLine(more)].join(sep) : shown.join(sep);
}
