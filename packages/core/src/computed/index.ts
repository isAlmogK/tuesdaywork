// Values of computed columns: Rollup and Formula. Pure, with no package imports, so the web app's Client Components
// import it at runtime through `@tuesday/core/computed`; core uses it to check column settings when they are saved.

import { type FValue, FormulaError, type Ref, evaluate, formulaRefs, parseCached, parseFormula, rewriteRefs, toText } from "./formula.ts";

export { FORMULA_FUNCTIONS, MAX_FORMULA_LENGTH } from "./formula.ts";
export { parseTimestamp } from "./timestamp.ts";

export interface CColumn { id: string; type: string; title: string; scope: "item" | "subitem" | string; settings: Record<string, unknown> }
export interface CItem { id: string; values: Record<string, unknown>; createdAt: string; updatedAt: string }
/** What a computed cell can read: its scope's columns and, for rollups, the item's subitems and their columns. */
export interface Scope { columns: CColumn[]; subitemsOf(itemId: string): CItem[]; subitemColumns: CColumn[]; today: string }

export type Computed =
  | { kind: "number"; value: number }
  | { kind: "text"; value: string }
  | { kind: "boolean"; value: boolean }
  | { kind: "date"; value: string }
  | { kind: "range"; from: string; to: string }
  | { kind: "error"; message: string }
  | null;

export const ROLLUP_FUNCTIONS = ["sum", "avg", "min", "max", "count", "span", "days", "earliest", "latest"] as const;
export type RollupFunction = (typeof ROLLUP_FUNCTIONS)[number];

const NUMBER_SOURCES = new Set(["numbers", "rating", "formula"]);
export function rollupFunctionsFor(sourceType: string): RollupFunction[] {
  if (NUMBER_SOURCES.has(sourceType)) return ["sum", "avg", "min", "max", "count"];
  if (sourceType === "timeline") return ["span", "days", "count"];
  if (sourceType === "date") return ["span", "earliest", "latest", "count"];
  return ["count"];
}

/** Column types a formula can read. Timelines (and span rollups) need #Start or #End. */
export const FORMULA_REF_TYPES: ReadonlySet<string> = new Set([
  "numbers", "rating", "text", "long_text", "link", "email", "phone", "status", "priority", "dropdown", "checkbox",
  "date", "timeline", "created", "last_updated", "formula", "rollup",
]);
const RANGE_TYPES = new Set(["timeline", "rollup"]);
/** A formula reading a formula reading a formula…: at most this many levels. */
export const MAX_FORMULA_CHAIN = 10;

const DAY_MS = 86_400_000;
const clean = (n: number) => Number(n.toPrecision(12));
const isEmpty = (v: unknown) => v === undefined || v === null || v === "" || (Array.isArray(v) && v.length === 0);
const isDay = (v: unknown): v is string => typeof v === "string" && /^\d{4}-\d{2}-\d{2}$/.test(v);
const labelName = (column: CColumn, id: unknown, key: "labels" | "options") => {
  const list = column.settings[key];
  return Array.isArray(list) ? (list as { id: string; name: string }[]).find((l) => l.id === id)?.name ?? null : null;
};

// ---- Formula ----

function fromComputed(c: Computed, ref: Ref, title: string): FValue {
  if (ref.part && c !== null && c.kind !== "range" && c.kind !== "error") {
    throw new FormulaError(`#Start and #End work on timelines and span rollups, not on ${title}`);
  }
  if (c === null) return null;
  switch (c.kind) {
    case "number":
    case "text":
    case "boolean":
      return c.value;
    case "date":
      return { date: c.value };
    case "range":
      if (!ref.part) throw new FormulaError(`Use {${title}#Start} or {${title}#End}`);
      return { date: ref.part === "start" ? c.from : c.to };
    case "error":
      throw new FormulaError(c.message);
  }
}

/**
 * Values of formulas and rollups already worked out in one evaluation, by item and column: a formula that reads
 * another formula many times (which reads another...) works each one out once, not once per reference.
 */
type Memo = Map<string, Computed>;
function memoized(memo: Memo, item: CItem, column: CColumn, work: () => Computed): Computed {
  const key = `${item.id}\u0000${column.id}`;
  if (memo.has(key)) return memo.get(key)!;
  const value = work();
  memo.set(key, value);
  return value;
}

function refValue(item: CItem, ref: Ref, scope: Scope, depth: number, memo: Memo): FValue {
  const column = scope.columns.find((c) => c.id === ref.name);
  if (!column) throw new FormulaError("A column in this formula was deleted");
  if (ref.part && !RANGE_TYPES.has(column.type)) throw new FormulaError(`#Start and #End work on timelines, not on ${column.title}`);
  const raw = item.values[column.id];
  switch (column.type) {
    case "numbers":
    case "rating":
      return typeof raw === "number" ? raw : null;
    case "text":
    case "long_text":
    case "email":
    case "phone":
      return typeof raw === "string" ? raw : null;
    case "link": {
      const v = raw as { url?: unknown; text?: unknown } | undefined;
      return typeof v?.text === "string" && v.text ? v.text : typeof v?.url === "string" ? v.url : null;
    }
    case "status":
    case "priority":
      return labelName(column, raw, "labels");
    case "dropdown":
      return Array.isArray(raw) ? raw.map((id) => labelName(column, id, "options")).filter((x): x is string => x !== null).join(", ") || null : null;
    case "checkbox":
      return raw === true;
    case "date": {
      const day = (raw as { date?: unknown } | undefined)?.date;
      return isDay(day) ? { date: day } : null;
    }
    case "timeline": {
      if (!ref.part) throw new FormulaError(`Use {${column.title}#Start} or {${column.title}#End}`);
      const v = raw as { from?: unknown; to?: unknown } | undefined;
      const day = ref.part === "start" ? v?.from : v?.to;
      return isDay(day) ? { date: day } : null;
    }
    case "created":
      return { date: item.createdAt.slice(0, 10) };
    case "last_updated":
      return { date: item.updatedAt.slice(0, 10) };
    case "formula":
      return fromComputed(memoized(memo, item, column, () => formulaAt(item, column, scope, depth + 1, memo)), ref, column.title);
    case "rollup":
      return fromComputed(memoized(memo, item, column, () => rollupAt(item, column, scope, memo)), ref, column.title);
    default:
      throw new FormulaError(`${column.title} can't be used in a formula`);
  }
}

function toComputed(v: FValue): Computed {
  if (v === null || v === "") return null;
  if (typeof v === "number") return Number.isFinite(v) ? { kind: "number", value: v } : { kind: "error", message: "The result is not a number" };
  if (typeof v === "string") return { kind: "text", value: v };
  if (typeof v === "boolean") return { kind: "boolean", value: v };
  return { kind: "date", value: v.date };
}

function formulaAt(item: CItem, column: CColumn, scope: Scope, depth: number, memo: Memo): Computed {
  if (depth > MAX_FORMULA_CHAIN) return { kind: "error", message: `A formula can read other formulas at most ${MAX_FORMULA_CHAIN} deep` };
  const expression = typeof column.settings.expression === "string" ? column.settings.expression : "";
  if (!expression.trim()) return null;
  const parsed = parseCached(expression);
  if (!parsed.ok) return { kind: "error", message: parsed.error };
  try {
    return toComputed(evaluate(parsed.ast, { today: scope.today, ref: (r) => refValue(item, r, scope, depth, memo) }));
  } catch (err) {
    if (err instanceof FormulaError) return { kind: "error", message: err.message };
    if (err instanceof RangeError) return { kind: "error", message: "The formula couldn't be worked out" };
    throw err;
  }
}

/** A formula column's value for one item (or subitem): scope.columns are the columns of the formula's scope. */
export function formulaValue(item: CItem, column: CColumn, scope: Scope): Computed {
  return formulaAt(item, column, scope, 0, new Map());
}

// ---- Rollup ----

/** A rollup column's value: its function over the item's subitems' values in the source subitem column. */
export function rollupValue(item: CItem, column: CColumn, scope: Scope): Computed {
  return rollupAt(item, column, scope, new Map());
}

function rollupAt(item: CItem, column: CColumn, scope: Scope, memo: Memo): Computed {
  const fn = column.settings.function as RollupFunction;
  const source = scope.subitemColumns.find((c) => c.id === column.settings.sourceColumnId);
  if (!source || !rollupFunctionsFor(source.type).includes(fn)) return null;
  const subs = scope.subitemsOf(item.id);
  if (subs.length === 0) return null;
  const subScope: Scope = { columns: scope.subitemColumns, subitemColumns: [], subitemsOf: () => [], today: scope.today };
  const formula = (sub: CItem) => memoized(memo, sub, source, () => formulaAt(sub, source, subScope, 0, memo));

  if (fn === "count") {
    const n = subs.filter((s) => {
      if (source.type !== "formula") return !isEmpty(s.values[source.id]);
      const v = formula(s);
      return v !== null && v.kind !== "error";
    }).length;
    return { kind: "number", value: n };
  }
  if (NUMBER_SOURCES.has(source.type)) {
    const nums = subs.map((s) => {
      if (source.type === "formula") {
        const v = formula(s);
        return v?.kind === "number" ? v.value : null;
      }
      const raw = s.values[source.id];
      return typeof raw === "number" && Number.isFinite(raw) ? raw : null;
    }).filter((x): x is number => x !== null);
    if (nums.length === 0) return null;
    const sum = nums.reduce((a, b) => a + b, 0);
    const value = fn === "sum" ? sum : fn === "avg" ? sum / nums.length : fn === "min" ? Math.min(...nums) : Math.max(...nums);
    return { kind: "number", value: clean(value) };
  }
  if (source.type === "timeline") {
    const ranges = subs.map((s) => s.values[source.id] as { from?: unknown; to?: unknown } | undefined)
      .filter((v): v is { from: string; to: string } => isDay(v?.from) && isDay(v?.to));
    if (ranges.length === 0) return null;
    if (fn === "days") {
      const days = ranges.reduce((n, r) => n + Math.round((Date.parse(r.to) - Date.parse(r.from)) / DAY_MS) + 1, 0);
      return { kind: "number", value: days };
    }
    return { kind: "range", from: ranges.map((r) => r.from).sort()[0]!, to: ranges.map((r) => r.to).sort().at(-1)! };
  }
  if (source.type === "date") {
    const days = subs.map((s) => (s.values[source.id] as { date?: unknown } | undefined)?.date).filter(isDay).sort();
    if (days.length === 0) return null;
    if (fn === "earliest") return { kind: "date", value: days[0]! };
    if (fn === "latest") return { kind: "date", value: days.at(-1)! };
    return { kind: "range", from: days[0]!, to: days.at(-1)! };
  }
  return null;
}

// ---- Save-time checks ----

/** Null when the rollup settings fit the board; otherwise what's wrong. */
export function checkRollup(settings: { sourceColumnId?: unknown; function?: unknown }, boardColumns: CColumn[]): string | null {
  if (settings.sourceColumnId === undefined) return null;
  const source = boardColumns.find((c) => c.id === settings.sourceColumnId && c.scope === "subitem");
  if (!source) return "sourceColumnId must be a subitem column of this board";
  const fns = rollupFunctionsFor(source.type);
  if (!fns.includes(settings.function as RollupFunction)) {
    return `${String(settings.function)} doesn't work on ${source.title} (${source.type}). Use one of: ${fns.join(", ")}`;
  }
  return null;
}

const refsOf = (expression: string): string[] => {
  const parsed = parseCached(expression);
  return parsed.ok ? formulaRefs(parsed.ast).map((r) => r.name) : [];
};

/**
 * Checks a formula before it is saved and returns it with each {Title} rewritten to {<column id>}. References must
 * name exactly one column of the formula's scope, of a type formulas can read, and must not lead back to the formula.
 */
export function checkFormula(
  expression: string, column: { id?: string; scope: string }, boardColumns: CColumn[],
): { ok: true; expression: string } | { ok: false; error: string } {
  if (!expression.trim()) return { ok: true, expression: "" };
  const parsedFirst = parseFormula(expression);
  if (!parsedFirst.ok) return parsedFirst;
  const candidates = boardColumns.filter((c) => c.scope === column.scope);
  const rewritten = rewriteRefs(expression, (name) => {
    const byId = candidates.find((c) => c.id === name);
    if (byId) return byId.id;
    const key = name.trim().toLowerCase();
    const matches = candidates.filter((c) => c.title.trim().toLowerCase() === key);
    if (matches.length === 0) return { error: `No column "${name}" here. Columns: ${candidates.map((c) => c.title).join(", ")}` };
    if (matches.length > 1) return { error: `Two columns are called "${name}": write {${matches[0]!.id}} for the one you mean` };
    return matches[0]!.id;
  });
  if (!rewritten.ok) return rewritten;
  const parsed = parseFormula(rewritten.expression);
  if (!parsed.ok) return parsed;
  for (const ref of formulaRefs(parsed.ast)) {
    const target = candidates.find((c) => c.id === ref.name)!;
    if (!FORMULA_REF_TYPES.has(target.type)) return { ok: false, error: `${target.title} (${target.type}) can't be used in a formula` };
    if (ref.part && !RANGE_TYPES.has(target.type)) return { ok: false, error: `#Start and #End work on timelines, not on ${target.title}` };
    if (target.type === "timeline" && !ref.part) return { ok: false, error: `Use {${target.title}#Start} or {${target.title}#End}` };
  }
  // Cycles and depth through other formulas. Their stored expressions already use ids.
  const formulas = new Map(candidates.filter((c) => c.type === "formula" && c.id !== column.id)
    .map((c) => [c.id, refsOf(typeof c.settings.expression === "string" ? c.settings.expression : "")]));
  const depthOf = new Map<string, number>();
  const visit = (id: string, path: Set<string>): number | "cycle" => {
    if (id === column.id || path.has(id)) return "cycle";
    const refs = formulas.get(id);
    if (!refs) return 0;
    const known = depthOf.get(id);
    if (known !== undefined) return known;
    path.add(id);
    let deepest = 0;
    for (const r of refs) {
      const d = visit(r, path);
      if (d === "cycle") return "cycle";
      deepest = Math.max(deepest, d);
    }
    path.delete(id);
    depthOf.set(id, deepest + 1);
    return deepest + 1;
  };
  let chain = 0;
  for (const ref of formulaRefs(parsed.ast)) {
    const d = visit(ref.name, new Set());
    if (d === "cycle") return { ok: false, error: "The formula is circular: it reads itself through other formulas" };
    chain = Math.max(chain, d);
  }
  if (chain >= MAX_FORMULA_CHAIN) return { ok: false, error: `A formula can read other formulas at most ${MAX_FORMULA_CHAIN} deep` };
  return { ok: true, expression: rewritten.expression };
}

/** A stored expression with column titles in place of ids, for editing. Ids of deleted columns stay as they are. */
export function displayFormula(expression: string, columns: CColumn[]): string {
  const shown = rewriteRefs(expression, (id) => columns.find((c) => c.id === id)?.title ?? id, "title");
  return shown.ok ? shown.expression : expression;
}

/** A computed value as plain text (sorting, search, exports). Numbers unformatted. */
export function computedText(c: Computed): string {
  if (c === null) return "";
  switch (c.kind) {
    case "number": return toText(c.value);
    case "text": return c.value;
    case "boolean": return c.value ? "Yes" : "No";
    case "date": return c.value;
    case "range": return `${c.from} – ${c.to}`;
    case "error": return "Error";
  }
}
