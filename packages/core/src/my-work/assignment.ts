// packages/core/src/my-work/assignment.ts
export interface ColumnLike { id: string; type: string; title?: string; scope: "item" | "subitem"; position: number; settings: Record<string, unknown> }
export interface Label { id: string; name: string; color: string }

const byPosition = (a: ColumnLike, b: ColumnLike) => a.position - b.position;
export const firstOfType = (cols: ColumnLike[], type: string) => cols.filter((c) => c.type === type).sort(byPosition)[0];
export const labels = (col: ColumnLike) => (Array.isArray(col.settings.labels) ? (col.settings.labels as Label[]) : []);

const titledPriority = (c: ColumnLike) => c.type === "status" && c.title?.trim().toLowerCase() === "priority";

/** The item's Status column: its first status column not titled "Priority" (spec 2026-12-01-tuesday-my-work-add-and-focus, section 3). */
export const statusColumnOf = (cols: ColumnLike[]) => cols.filter((c) => c.type === "status" && !titledPriority(c)).sort(byPosition)[0];

/** The item's Priority column: its first priority column, else its first status column titled "Priority" (boards copied
 *  from monday often have one). A status column's labels rank in their order, as a priority column's do. */
export const priorityColumnOf = (cols: ColumnLike[]) => firstOfType(cols, "priority") ?? cols.filter(titledPriority).sort(byPosition)[0];

export function countedPeopleColumns(cols: ColumnLike[]): ColumnLike[] {
  return cols.filter((c) => c.type === "people" && c.settings.countsForMyWork !== false).sort(byPosition);
}

export function assigneesOf(values: Record<string, unknown>, cols: ColumnLike[]): Set<string> {
  const out = new Set<string>();
  for (const c of countedPeopleColumns(cols)) {
    const v = values[c.id];
    if (Array.isArray(v)) for (const id of v) if (typeof id === "string") out.add(id);
  }
  return out;
}

/** The labels a column's settings choose as done, in label order: doneLabelIds when set ([] means none), else the
 *  older doneLabelId when it names a label. Null when neither chooses, so the automatic rule applies. */
export function chosenDoneLabelIds(col: ColumnLike): Set<string> | null {
  const all = labels(col);
  const list = col.settings.doneLabelIds;
  if (Array.isArray(list)) return new Set(all.filter((l) => list.includes(l.id)).map((l) => l.id));
  const single = col.settings.doneLabelId;
  if (typeof single === "string" && all.some((l) => l.id === single)) return new Set([single]);
  return null;
}

/** The board UI's rule (apps/web/src/columns/shared/done.ts): the chosen labels (chosenDoneLabelIds), else labels named
 *  Done, else green labels. The set keeps label order, so its first entry is the label to set when marking done. */
export function doneLabelIds(col: ColumnLike): Set<string> {
  const chosen = chosenDoneLabelIds(col);
  if (chosen) return chosen;
  const all = labels(col);
  const named = all.filter((l) => l.name.trim().toLowerCase() === "done");
  return new Set((named.length ? named : all.filter((l) => l.color === "green")).map((l) => l.id));
}

export function isDone(values: Record<string, unknown>, cols: ColumnLike[]): boolean {
  const col = statusColumnOf(cols);
  const v = col ? values[col.id] : undefined;
  return col !== undefined && typeof v === "string" && doneLabelIds(col).has(v);
}

const HOLD_NAMES = new Set(["on hold", "paused", "blocked", "waiting", "stuck"]);

/** Labels that count as on hold: holdLabelIds when set ([] means none), else labels named On hold, Paused, Blocked,
 *  Waiting or Stuck. A Done label is never on hold: the Done rule wins. */
export function holdLabelIds(col: ColumnLike): Set<string> {
  const all = labels(col);
  const done = doneLabelIds(col);
  const chosen = col.settings.holdLabelIds;
  const held = Array.isArray(chosen)
    ? all.filter((l) => chosen.includes(l.id))
    : all.filter((l) => HOLD_NAMES.has(l.name.trim().toLowerCase()));
  return new Set(held.filter((l) => !done.has(l.id)).map((l) => l.id));
}

/** Labels that count as stuck: red labels that aren't Done. */
export function stuckLabelIds(col: ColumnLike): Set<string> {
  const done = doneLabelIds(col);
  return new Set(labels(col).filter((l) => l.color === "red" && !done.has(l.id)).map((l) => l.id));
}

export function isOnHold(values: Record<string, unknown>, cols: ColumnLike[]): boolean {
  const col = statusColumnOf(cols);
  const v = col ? values[col.id] : undefined;
  return col !== undefined && typeof v === "string" && holdLabelIds(col).has(v);
}

const rankOf = (c: ColumnLike): number | null => (typeof c.settings.myWorkDateRank === "number" ? c.settings.myWorkDateRank : null);

/** The Date and Timeline columns My Work reads, in order: those with settings.myWorkDateRank, by rank then position;
 *  with none ranked, the first Date column, then the first Timeline (spec 2026-12-01-tuesday-my-work-quick-add-dates). */
export function myWorkDateColumns(cols: ColumnLike[]): ColumnLike[] {
  const ranked = cols
    .filter((c) => (c.type === "date" || c.type === "timeline") && rankOf(c) !== null)
    .sort((a, b) => rankOf(a)! - rankOf(b)! || a.position - b.position);
  if (ranked.length) return ranked;
  return [firstOfType(cols, "date"), firstOfType(cols, "timeline")].filter((c): c is ColumnLike => c !== undefined);
}

/** A Date column's day, or a Timeline column's end, from an item's values. */
export function dayOf(values: Record<string, unknown>, column: ColumnLike): string | null {
  const v = values[column.id] as { date?: unknown; to?: unknown } | null | undefined;
  const day = column.type === "timeline" ? v?.to : v?.date;
  return typeof day === "string" ? day : null;
}

/** The first column My Work reads that has a date, and that date. */
function datedFrom(values: Record<string, unknown>, cols: ColumnLike[]): { date: string; column: ColumnLike } | null {
  for (const column of myWorkDateColumns(cols)) {
    const date = dayOf(values, column);
    if (date) return { date, column };
  }
  return null;
}

export function itemDate(values: Record<string, unknown>, cols: ColumnLike[]): string | null {
  return datedFrom(values, cols)?.date ?? null;
}

export type RollupDate = { kind: "date"; value: string } | { kind: "range"; from: string; to: string };
const DATE_ROLLUPS = new Set(["span", "earliest", "latest"]);

/** Item-scope Rollup columns whose function gives a date (span, earliest, latest), by position. */
export const dateRollupColumns = (cols: ColumnLike[]) =>
  cols.filter((c) => c.type === "rollup" && c.scope === "item" && DATE_ROLLUPS.has(c.settings.function as string)).sort(byPosition);

/** My Work's date for an item: the date columns' first value (a Timeline gives its end and its start), else the first
 *  date rollup's value through readRollup, which the caller supplies because it has the subitems (a range rollup counts
 *  like a Timeline). Spec 2026-12-01-tuesday-my-work-focus-today. */
export function myWorkDate(
  values: Record<string, unknown>, cols: ColumnLike[], readRollup?: (column: ColumnLike) => RollupDate | null,
): { date: string; start: string | null; column: ColumnLike } | null {
  const own = datedFrom(values, cols);
  if (own) {
    const from = own.column.type === "timeline" ? (values[own.column.id] as { from?: unknown } | null)?.from : null;
    return { ...own, start: typeof from === "string" ? from : null };
  }
  if (!readRollup) return null;
  for (const column of dateRollupColumns(cols)) {
    const v = readRollup(column);
    if (v?.kind === "date") return { date: v.value, start: null, column };
    if (v?.kind === "range") return { date: v.to, start: v.from, column };
  }
  return null;
}

/** The column My Work shows in a row's date slot: the one its date came from, else the first column it reads. */
export function dateColumnOf(values: Record<string, unknown>, cols: ColumnLike[]): ColumnLike | undefined {
  return datedFrom(values, cols)?.column ?? myWorkDateColumns(cols)[0];
}

export function priorityRank(values: Record<string, unknown>, cols: ColumnLike[]): number | null {
  const col = priorityColumnOf(cols);
  const v = col ? values[col.id] : undefined;
  if (!col || typeof v !== "string") return null;
  const i = labels(col).findIndex((l) => l.id === v);
  return i < 0 ? null : i + 1;
}

export function priorityName(values: Record<string, unknown>, cols: ColumnLike[]): string | null {
  const col = priorityColumnOf(cols);
  const v = col ? values[col.id] : undefined;
  return (col && labels(col).find((l) => l.id === v)?.name) ?? null;
}
