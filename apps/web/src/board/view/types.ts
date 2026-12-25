// A board view: what the toolbar controls. It lives in the URL (codec.ts) and is applied on the client (apply.ts).

export const FILTER_OPS = [
  "is", "is_not", "includes", "empty", "contains", "eq", "neq", "gt", "lt",
  "overdue", "today", "this_week", "before", "after", "checked", "unchecked", "not_empty",
] as const;
export type FilterOp = (typeof FILTER_OPS)[number];
export type FilterValue = string | number | string[];
export interface FilterRule { columnId: string; op: FilterOp; value?: FilterValue }

/** columnId "name" sorts by the item name. */
export interface SortRule { columnId: string; dir: "asc" | "desc" }

export type DateBucket = "week" | "month";
export type GroupBy =
  | { kind: "groups" }
  | { kind: "column"; columnId: string }
  | { kind: "date"; columnId: string; bucket: DateBucket };

export interface ViewState {
  search: string;
  /** User ids, or ME for the signed-in user. */
  people: string[];
  filters: FilterRule[];
  sorts: SortRule[];
  /** null: the view kind's default (board groups for the table, the first status column for the kanban). */
  groupBy: GroupBy | null;
  hidden: string[];
}

export const EMPTY_VIEW: ViewState = { search: "", people: [], filters: [], sorts: [], groupBy: null, hidden: [] };

/** The person filter's token for the signed-in user, so a shared link means "me" for whoever opens it. */
export const ME = "me";
