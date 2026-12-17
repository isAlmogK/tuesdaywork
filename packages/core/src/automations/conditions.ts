import { isFieldCondition, TODAY, type ColumnCondition, type Condition } from "../automation-text.ts";

export interface ConditionColumn { id: string; type: string }

const isEmpty = (v: unknown) => v === undefined || v === null || v === "" || v === false || (Array.isArray(v) && v.length === 0);

/** Arrays compare as sets, so People [a, b] equals [b, a]. */
const canonical = (v: unknown): string => JSON.stringify(Array.isArray(v) ? [...v].map((x) => JSON.stringify(x)).sort() : v);

/** A Date value's day, a Timeline's end, or a plain YYYY-MM-DD string. */
function dayOf(v: unknown): string | null {
  if (typeof v === "string") return v;
  if (typeof v === "object" && v !== null) {
    const o = v as { date?: unknown; to?: unknown };
    if (typeof o.date === "string") return o.date;
    if (typeof o.to === "string") return o.to;
  }
  return null;
}

export function conditionMet(cond: ColumnCondition, values: Record<string, unknown>, col: ConditionColumn | undefined, today: string): boolean {
  const v = values[cond.columnId];
  const target = cond.value === TODAY ? today : cond.value;
  switch (cond.op) {
    case "is_empty":
      return isEmpty(v);
    case "is_not_empty":
      return !isEmpty(v);
    case "is":
    case "is_not": {
      const same = col?.type === "date" || col?.type === "timeline"
        ? dayOf(v) !== null && dayOf(v) === dayOf(target)
        : v !== undefined && canonical(v) === canonical(target);
      return cond.op === "is" ? same : !same;
    }
    case "contains":
      if (typeof v === "string" && typeof target === "string") return v.toLowerCase().includes(target.toLowerCase());
      return Array.isArray(v) && v.includes(target);
    case "before":
    case "after": {
      const day = dayOf(v);
      const other = dayOf(target);
      if (!day || !other) return false;
      return cond.op === "before" ? day < other : day > other;
    }
  }
}

/** Lookup conditions are judged by the runner against the lookup's answer (mail-rule.ts), never against an item. */
export function conditionsMet(conds: Condition[], values: Record<string, unknown>, cols: ConditionColumn[], today: string): boolean {
  return conds.every((c) => isFieldCondition(c) || conditionMet(c, values, cols.find((col) => col.id === c.columnId), today));
}
