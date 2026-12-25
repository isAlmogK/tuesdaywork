import type { Computed } from "@tuesday/core/computed";
import type { DateValue } from "@/columns/date/value";
import { toIsoDay, weekStart } from "@/lib/days";
import type { Column, Item } from "@/lib/types";
import { ME, type FilterOp, type FilterRule, type FilterValue } from "./types";

const LABEL_TYPES = new Set(["status", "priority", "dropdown"]);
const TEXT_TYPES = new Set(["text", "long_text", "link", "email", "phone", "tags", "location"]);
const COMPUTED_TYPES = new Set(["formula", "rollup"]);
const TIMESTAMP_TYPES = new Set(["created", "last_updated"]);
const VALUE_FREE: ReadonlySet<FilterOp> = new Set(["empty", "not_empty", "overdue", "today", "this_week", "checked", "unchecked"]);

export const OP_LABELS: Record<FilterOp, string> = {
  is: "is", is_not: "is not", includes: "includes", empty: "is empty", contains: "contains",
  eq: "=", neq: "≠", gt: ">", lt: "<",
  overdue: "is overdue", today: "is today", this_week: "is this week", before: "is before", after: "is after",
  checked: "is checked", unchecked: "is not checked", not_empty: "is not empty",
};

export function operatorsFor(type: string): FilterOp[] {
  if (LABEL_TYPES.has(type)) return ["is", "is_not", "empty"];
  if (type === "people") return ["includes", "empty"];
  if (type === "date") return ["overdue", "today", "this_week", "before", "after", "empty"];
  if (type === "numbers") return ["eq", "neq", "gt", "lt", "empty"];
  if (TEXT_TYPES.has(type)) return ["contains", "empty"];
  if (type === "checkbox") return ["checked", "unchecked"];
  if (COMPUTED_TYPES.has(type)) return ["eq", "neq", "gt", "lt", "contains", "before", "after", "empty"];
  if (TIMESTAMP_TYPES.has(type)) return ["today", "this_week", "before", "after"];
  // A goal's numbers come from goals.progress, not the cell, so it filters only on whether a goal is set.
  if (type === "goal") return ["empty", "not_empty"];
  return [];
}

export function needsValue(op: FilterOp): boolean {
  return !VALUE_FREE.has(op);
}

export function filterableColumns(columns: Column[]): Column[] {
  return columns.filter((c) => operatorsFor(c.type).length > 0);
}

/** A new rule for a column: its first operator and no value yet. */
export function newRule(column: Column): FilterRule {
  return { columnId: column.id, op: operatorsFor(column.type)[0]! };
}

/** Changing the operator keeps the value only when the new operator uses one. */
export function withOp(rule: FilterRule, op: FilterOp): FilterRule {
  return needsValue(op) ? { ...rule, op } : { columnId: rule.columnId, op };
}

export interface FilterContext {
  columns: Column[];
  /** Today as YYYY-MM-DD (local). */
  today: string;
  isDone(item: Item): boolean;
  /** A Formula or Rollup column's value for an item (columns/shared/computed.ts). */
  computed?(item: Item, column: Column): Computed;
}

const hasValue = (value: FilterValue | undefined): value is FilterValue =>
  value !== undefined && value !== "" && !(Array.isArray(value) && value.length === 0);
const asList = (value: FilterValue): string[] => (Array.isArray(value) ? value : [String(value)]);
const isEmptyValue = (raw: unknown) => raw === undefined || raw === null || raw === "" || (Array.isArray(raw) && raw.length === 0);

function idsOf(raw: unknown): string[] {
  if (typeof raw === "string") return [raw];
  return Array.isArray(raw) ? raw.filter((x): x is string => typeof x === "string") : [];
}

function textOf(raw: unknown): string {
  if (typeof raw === "string") return raw;
  if (Array.isArray(raw)) return raw.join(" ");
  if (raw && typeof raw === "object") {
    const v = raw as { url?: unknown; text?: unknown; address?: unknown };
    return [v.text, v.url, v.address].filter((x): x is string => typeof x === "string").join(" ");
  }
  return "";
}

export function matchesRule(item: Item, rule: FilterRule, ctx: FilterContext): boolean {
  const column = ctx.columns.find((c) => c.id === rule.columnId);
  // A rule for a deleted column, with an operator its type doesn't have, or still being written hides nothing.
  if (!column || !operatorsFor(column.type).includes(rule.op)) return true;
  if (needsValue(rule.op) && !hasValue(rule.value)) return true;
  if (COMPUTED_TYPES.has(column.type)) return matchesComputed(ctx.computed?.(item, column) ?? null, rule);
  if (TIMESTAMP_TYPES.has(column.type)) {
    const ms = Date.parse(column.type === "created" ? item.createdAt : item.updatedAt);
    return Number.isNaN(ms) ? false : matchesDay(toIsoDay(new Date(ms)), rule, ctx.today);
  }
  const raw = item.values[column.id];
  if (rule.op === "empty") return isEmptyValue(raw);
  if (rule.op === "not_empty") return !isEmptyValue(raw);

  if (LABEL_TYPES.has(column.type) || column.type === "people") {
    const wanted = asList(rule.value!);
    const any = idsOf(raw).some((id) => wanted.includes(id));
    return rule.op === "is_not" ? !any : any;
  }
  if (column.type === "date") {
    const day = (raw as DateValue | undefined)?.date;
    if (typeof day !== "string") return false;
    switch (rule.op) {
      case "overdue": return day < ctx.today && !ctx.isDone(item);
      case "today": return day === ctx.today;
      case "this_week": return weekStart(day) === weekStart(ctx.today);
      case "before": return day < String(rule.value);
      case "after": return day > String(rule.value);
      default: return true;
    }
  }
  if (column.type === "numbers") {
    const n = Number(rule.value);
    if (!Number.isFinite(n)) return true;
    if (typeof raw !== "number") return false;
    switch (rule.op) {
      case "eq": return raw === n;
      case "neq": return raw !== n;
      case "gt": return raw > n;
      case "lt": return raw < n;
      default: return true;
    }
  }
  if (TEXT_TYPES.has(column.type)) return textOf(raw).toLowerCase().includes(String(rule.value).trim().toLowerCase());
  if (column.type === "checkbox") return rule.op === "checked" ? raw === true : raw !== true;
  return true;
}

function matchesDay(day: string, rule: FilterRule, today: string): boolean {
  switch (rule.op) {
    case "today": return day === today;
    case "this_week": return weekStart(day) === weekStart(today);
    case "before": return day < String(rule.value);
    case "after": return day > String(rule.value);
    default: return true;
  }
}

/** Numbers compare as numbers, before / after read a date (a range's start), contains reads the shown text. */
function matchesComputed(value: Computed, rule: FilterRule): boolean {
  if (rule.op === "empty") return value === null;
  if (value === null || value.kind === "error") return false;
  if (rule.op === "eq" || rule.op === "neq" || rule.op === "gt" || rule.op === "lt") {
    const n = Number(rule.value);
    if (!Number.isFinite(n)) return true;
    if (value.kind !== "number") return false;
    return rule.op === "eq" ? value.value === n : rule.op === "neq" ? value.value !== n : rule.op === "gt" ? value.value > n : value.value < n;
  }
  if (rule.op === "before" || rule.op === "after") {
    const day = value.kind === "date" ? value.value : value.kind === "range" ? value.from : null;
    return day !== null && matchesDay(day, rule, "");
  }
  if (rule.op === "contains") {
    const text = value.kind === "range" ? `${value.from} ${value.to}` : String(value.value);
    return text.toLowerCase().includes(String(rule.value).trim().toLowerCase());
  }
  return true;
}

/** Rules are joined with AND. */
export function matchesFilters(item: Item, rules: FilterRule[], ctx: FilterContext): boolean {
  return rules.every((rule) => matchesRule(item, rule, ctx));
}

/** The person quick filter: any People column holds any of the picked people (ME is the signed-in user). */
export function matchesPeople(item: Item, people: string[], me: string, columns: Column[]): boolean {
  if (people.length === 0) return true;
  const wanted = new Set(people.map((p) => (p === ME ? me : p)));
  return columns.some((c) => c.type === "people" && idsOf(item.values[c.id]).some((id) => wanted.has(id)));
}
