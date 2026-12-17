import { FILTER_OPS, type FilterOp, type FilterRule, type FilterValue, type GroupBy, type SortRule, type ViewState } from "./types";

// The board view in the URL, so a filtered view can be shared as a link:
//   q=<search>  who=me,<userId>  f=<JSON [[columnId, op, value?], …]>  sort=<columnId|name>.<asc|desc>,…
//   g=groups | col.<columnId> | date.<columnId>.<week|month>  hide=<columnId>,…
// `view` (table or kanban) and `item` (the open item) stay in url-state.ts.
export const VIEW_PARAMS = ["q", "who", "f", "sort", "g", "hide"] as const;
export type ViewParam = (typeof VIEW_PARAMS)[number];
/** Remembered per board in localStorage: everything except the search text. */
const STORED_PARAMS: readonly ViewParam[] = ["who", "f", "sort", "g", "hide"];

type Params = Pick<URLSearchParams, "get">;

function list(raw: string | null): string[] {
  return raw ? raw.split(",").map((s) => s.trim()).filter(Boolean) : [];
}

function isFilterValue(v: unknown): v is FilterValue {
  return typeof v === "string" || (typeof v === "number" && Number.isFinite(v)) || (Array.isArray(v) && v.every((x) => typeof x === "string"));
}

function readFilters(raw: string | null): FilterRule[] {
  if (!raw) return [];
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    return [];
  }
  if (!Array.isArray(parsed)) return [];
  const rules: FilterRule[] = [];
  for (const entry of parsed) {
    if (!Array.isArray(entry)) continue;
    const [columnId, op, value] = entry as unknown[];
    if (typeof columnId !== "string" || !(FILTER_OPS as readonly unknown[]).includes(op)) continue;
    if (value === undefined) rules.push({ columnId, op: op as FilterOp });
    else if (isFilterValue(value)) rules.push({ columnId, op: op as FilterOp, value });
  }
  return rules;
}

function readSorts(raw: string | null): SortRule[] {
  return list(raw).flatMap((part) => {
    const match = /^(.+)\.(asc|desc)$/.exec(part);
    return match ? [{ columnId: match[1]!, dir: match[2] as SortRule["dir"] }] : [];
  });
}

function readGroupBy(raw: string | null): GroupBy | null {
  if (raw === "groups") return { kind: "groups" };
  const date = /^date\.(.+)\.(week|month)$/.exec(raw ?? "");
  if (date) return { kind: "date", columnId: date[1]!, bucket: date[2] as "week" | "month" };
  const column = /^col\.(.+)$/.exec(raw ?? "");
  return column ? { kind: "column", columnId: column[1]! } : null;
}

export function groupByParam(groupBy: GroupBy | null): string | null {
  if (!groupBy) return null;
  if (groupBy.kind === "groups") return "groups";
  return groupBy.kind === "column" ? `col.${groupBy.columnId}` : `date.${groupBy.columnId}.${groupBy.bucket}`;
}

export function readView(params: Params): ViewState {
  return {
    search: params.get("q") ?? "",
    people: list(params.get("who")),
    filters: readFilters(params.get("f")),
    sorts: readSorts(params.get("sort")),
    groupBy: readGroupBy(params.get("g")),
    hidden: list(params.get("hide")),
  };
}

/** The URL parameters for a view; null removes a parameter. */
export function viewParams(view: ViewState): Record<ViewParam, string | null> {
  return {
    q: view.search ? view.search : null,
    who: view.people.length ? view.people.join(",") : null,
    f: view.filters.length ? JSON.stringify(view.filters.map((r) => (r.value === undefined ? [r.columnId, r.op] : [r.columnId, r.op, r.value]))) : null,
    sort: view.sorts.length ? view.sorts.map((s) => `${s.columnId}.${s.dir}`).join(",") : null,
    g: groupByParam(view.groupBy),
    hide: view.hidden.length ? view.hidden.join(",") : null,
  };
}

export function hasViewParams(params: Params): boolean {
  return VIEW_PARAMS.some((key) => params.get(key) !== null);
}

/** The query string remembered for a board ("" for the default view). */
export function storedViewSearch(view: ViewState): string {
  const all = viewParams(view);
  const params = new URLSearchParams();
  for (const key of STORED_PARAMS) {
    const value = all[key];
    if (value !== null) params.set(key, value);
  }
  return params.toString();
}

export function isDefaultView(view: ViewState): boolean {
  return !view.search && storedViewSearch(view) === "";
}

export function ariaSort(sorts: SortRule[], columnId: string): "ascending" | "descending" | "none" {
  const rule = sorts.find((s) => s.columnId === columnId);
  if (!rule) return "none";
  return rule.dir === "asc" ? "ascending" : "descending";
}
