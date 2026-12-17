interface Orderable { date: string | null; priorityRank: number | null; name: string }

/** Rows inside a My Work section: by date, then priority (rank 1 first, none last), then name. `date` is the day the
 *  row's Date cell shows (a Timeline's end, a Rollup's last day), the same day that put it in its section. */
export function byDateThenPriority(a: Orderable, b: Orderable): number {
  return (a.date ?? "9999").localeCompare(b.date ?? "9999")
    || (a.priorityRank ?? 99) - (b.priorityRank ?? 99)
    || a.name.localeCompare(b.name, undefined, { sensitivity: "base" });
}
