import {
  type ActionType, type BoardColumnShape, type BoardShape, carryPlan, type ConditionOp, CREATOR, ENGAGED, ENGAGED_NAME, INTEREST_LABELS, INTERESTS, LOOKUP_FIELD_OPS,
  LOOKUP_FIELDS, REPLY_FIELD_OPS, REPLY_LABEL_FIELD, REPLY_LABEL_NAMES, REPLY_LABELS, type TeamBoardShape, TODAY, type TriggerType, WEEKDAYS,
} from "@tuesday/core/automation-text";
import { COLUMN_META, isKnownColumnType } from "@/columns/meta";
import type { BoardDetail, Member } from "@/lib/types";

/** A blank's choice. `group` heads a section of the list; `color` (a label colour name) puts a dot before status and priority labels. */
export interface BlankOption { value: string; label: string; group?: string; color?: string }

export function boardShapeOf(board: BoardDetail, members: Member[], extras: { boards?: TeamBoardShape[]; forms?: { id: string; title: string }[]; lookupSources?: BoardShape["lookupSources"] } = {}): BoardShape {
  return {
    id: board.id,
    name: board.name,
    columns: board.columns.map((c) => ({ id: c.id, title: c.title, type: c.type, scope: c.scope, settings: c.settings })),
    groups: board.groups.map((g) => ({ id: g.id, name: g.name })),
    // A member who hasn't set a name goes by their email, as elsewhere in the app, so no picker row is blank.
    members: members.map((m) => ({ userId: m.userId, name: m.name || m.email })),
    ...(extras.boards ? { boards: extras.boards } : {}),
    ...(extras.forms ? { forms: extras.forms } : {}),
    ...(extras.lookupSources ? { lookupSources: extras.lookupSources } : {}),
  };
}

export const TRIGGER_OPTIONS: { value: TriggerType; label: string }[] = [
  { value: "item_created", label: "an item is created" },
  { value: "column_changed", label: "a column changes" },
  { value: "moved_to_group", label: "an item moves to a group" },
  { value: "moved_to_board", label: "an item is moved to this board" },
  { value: "subitems_done", label: "all subitems are done" },
  { value: "comment_added", label: "a comment is added" },
  { value: "date_arrives", label: "a date arrives" },
  { value: "schedule", label: "on a schedule" },
  { value: "email_from_unknown", label: "an email arrives from someone not on this board" },
  { value: "email_received", label: "a reply arrives on an item" },
];

/** Triggers that start from a received email: the AI condition and the {reply.…} variables work only on these. */
export const MAIL_TRIGGERS: readonly TriggerType[] = ["email_from_unknown", "email_received"];
export const isMailTrigger = (type: TriggerType | null) => type !== null && MAIL_TRIGGERS.includes(type);

export const ACTION_LABELS: Record<ActionType, string> = {
  set_column: "set a column", move_to_group: "move the item to a group", assign_person: "assign a person",
  create_item: "create an item", create_subitem: "add a subitem", post_comment: "post a comment",
  notify: "notify someone", webhook: "call a webhook", send_email: "send an email", move_to_board: "move the item to another board",
  // Its blank follows: "then send the replies summary to ▢".
  reply_summary: "send the replies summary to",
};

export const OP_LABELS: Record<ConditionOp, string> = {
  is: "is", is_not: "is not", is_empty: "is empty", is_not_empty: "is not empty", contains: "contains", before: "is before", after: "is after",
};

export const REPEAT_OPTIONS: BlankOption[] = [
  { value: "week", label: "every week" }, { value: "day", label: "every day" }, { value: "hours", label: "every few hours" },
];
export const HOURS_OPTIONS: BlankOption[] = Array.from({ length: 24 }, (_, i) => ({ value: String(i + 1), label: i === 0 ? "1 hour" : `${i + 1} hours` }));
export const WEEKDAY_OPTIONS = WEEKDAYS.map((name, i) => ({ day: i + 1, name }));

const days = (n: number) => `${n} day${n === 1 ? "" : "s"}`;
export function offsetOptions(): BlankOption[] {
  const out: BlankOption[] = [];
  for (let d = -30; d <= 30; d++) out.push({ value: String(d), label: d === 0 ? "on the day" : d < 0 ? `${days(-d)} before` : `${days(d)} after` });
  return out;
}

const COMPUTED = new Set(["files", "item_id", "progress", "rollup", "formula", "created", "last_updated"]);
// A rule can look at a Doc or Goal cell (is empty / is not empty) but not fill one: the builder has no picker for them.
const NOT_SETTABLE = new Set([...COMPUTED, "doc", "goal"]);
/** Columns an action can write: not uploads, Doc cells, computed or read-only (imported) columns. */
export const isSettable = (c: BoardColumnShape) => !NOT_SETTABLE.has(c.type) && c.settings.readOnly !== true;
/** Columns a trigger or condition can look at. */
export const isComparable = (c: BoardColumnShape) => !COMPUTED.has(c.type);

export const columnOf = (board: BoardShape, id: string | undefined) => (id ? board.columns.find((c) => c.scope === "item" && c.id === id) : undefined);

const typeLabel = (type: string) => (isKnownColumnType(type) ? COLUMN_META[type].label : type);

/** From this many columns a mixed-type picker heads each type (the Combobox also shows search from 8 rows). */
const GROUP_AT = 8;

/**
 * A column picker's choices. A short list, or one of a single type, is flat in the board's order. A list of 8 or more
 * with mixed types heads each type by name: same-type columns sit together (the Combobox heads each run), types in the
 * order they first appear on the board.
 */
export function columnOptions(board: BoardShape, keep: (c: BoardColumnShape) => boolean = () => true): BlankOption[] {
  const kept = board.columns.filter((c) => c.scope === "item" && keep(c));
  const types = [...new Set(kept.map((c) => c.type))];
  if (types.length <= 1 || kept.length < GROUP_AT) return kept.map((c) => ({ value: c.id, label: c.title }));
  return types.flatMap((type) => kept.filter((c) => c.type === type).map((c) => ({ value: c.id, label: c.title, group: typeLabel(type) })));
}

export const groupOptions = (board: BoardShape): BlankOption[] => board.groups.map((g) => ({ value: g.id, label: g.name }));

/** The team's other boards (move_to_board, create_item elsewhere, moved_to_board's source). */
export const otherBoardOptions = (board: BoardShape): BlankOption[] =>
  (board.boards ?? []).filter((b) => b.id !== board.id).map((b) => ({ value: b.id, label: b.name }));

export const targetBoard = (board: BoardShape, id: string | undefined): TeamBoardShape | undefined => (id ? board.boards?.find((b) => b.id === id) : undefined);

export const targetGroupOptions = (board: BoardShape, boardId: string | undefined): BlankOption[] =>
  (targetBoard(board, boardId)?.groups ?? []).map((g) => ({ value: g.id, label: g.name }));

export const formOptions = (board: BoardShape): BlankOption[] => (board.forms ?? []).map((f) => ({ value: f.id, label: `through the ${f.title} form` }));

/**
 * Which of this board's item columns have a column of the same title and type on the target board. A copy
 * (create_item with copyValues) leaves Files out; a move takes them along. Null until the team's boards are loaded.
 */
export function carryPreview(board: BoardShape, boardId: string, mode: "move" | "copy"): { carried: string[]; notCarried: string[] } | null {
  const target = targetBoard(board, boardId);
  if (!target) return null;
  const from = board.columns.filter((c) => c.scope === "item" && (mode === "move" || c.type !== "files"));
  const plan = carryPlan(from, target.columns.filter((c) => c.scope === "item"));
  return { carried: plan.filter((p) => p.to).map((p) => p.from.title), notCarried: plan.filter((p) => !p.to).map((p) => p.from.title) };
}

const peopleColumns = (board: BoardShape): BlankOption[] =>
  board.columns.filter((c) => c.scope === "item" && c.type === "people").map((c) => ({ value: c.id, label: `the people in ${c.title}`, group: "Columns" }));
const memberOptions = (board: BoardShape): BlankOption[] => board.members.map((m) => ({ value: m.userId, label: m.name, group: "Members" }));

/** Who gets the replies summary: the rule's creator, then members. A schedule has no item, so no columns. */
export const summaryPersonOptions = (board: BoardShape): BlankOption[] => [{ value: CREATOR, label: "the rule's creator", group: "Rule" }, ...memberOptions(board)];

/** People to assign or notify, grouped as Item (the creator), Columns (People columns) and Members. */
export function personOptions(board: BoardShape, opts: { creator: boolean; columns: boolean }): BlankOption[] {
  return [
    ...(opts.creator ? [{ value: CREATOR, label: "the item's creator", group: "Item" }] : []),
    ...(opts.columns ? peopleColumns(board) : []),
    ...memberOptions(board),
  ];
}

/** send_email's recipients: People and Email columns (not on a schedule, which has no item), then members. A typed address is the Combobox's custom entry. */
export function recipientOptions(board: BoardShape, opts: { columns: boolean }): BlankOption[] {
  const emailColumns = board.columns.filter((c) => c.scope === "item" && c.type === "email").map((c) => ({ value: c.id, label: `the address in ${c.title}`, group: "Columns" }));
  return [...(opts.columns ? [...peopleColumns(board), ...emailColumns] : []), ...memberOptions(board)];
}

const BASE_OPS: ConditionOp[] = ["is", "is_not", "is_empty", "is_not_empty"];
export function opsFor(type: string): ConditionOp[] {
  if (type === "doc" || type === "location" || type === "goal") return ["is_empty", "is_not_empty"];
  if (["text", "long_text", "tags", "people"].includes(type)) return [...BASE_OPS, "contains"];
  if (type === "date") return [...BASE_OPS, "before", "after"];
  return BASE_OPS;
}

interface Labelled { id: string; name: string; color?: string }
const labelsOf = (c: BoardColumnShape): Labelled[] => {
  const raw = c.type === "dropdown" ? c.settings.options : c.settings.labels;
  return Array.isArray(raw) ? (raw as Labelled[]) : [];
};

/** A picker's choices for a column's value, or null when the value is typed in. */
export function valueOptions(col: BoardColumnShape, board: BoardShape): BlankOption[] | null {
  switch (col.type) {
    case "status":
    case "priority":
      // Here the colour is data: the dot matches the cell.
      return labelsOf(col).map((l) => ({ value: l.id, label: l.name, ...(l.color ? { color: l.color } : {}) }));
    case "dropdown":
      return labelsOf(col).map((l) => ({ value: l.id, label: l.name }));
    case "people":
      return board.members.map((m) => ({ value: m.userId, label: m.name }));
    case "checkbox":
      return [{ value: "true", label: "checked" }, { value: "false", label: "unchecked" }];
    default:
      return null;
  }
}

export type ValueContext = "value" | "condition";

/** A picker's string → the column's own value format. Conditions compare dates as YYYY-MM-DD and "contains" one person or tag. */
export function decodeValue(col: BoardColumnShape, raw: string, context: ValueContext, op?: ConditionOp): unknown {
  const single = context === "condition" && op === "contains";
  switch (col.type) {
    case "dropdown": return [raw];
    case "people": return single ? raw : [raw];
    case "tags": return single ? raw : raw.split(",").map((t) => t.trim()).filter(Boolean);
    case "checkbox": return raw === "true";
    case "numbers":
    case "rating": return Number(raw);
    case "date": return context === "condition" ? raw : { date: raw };
    case "link": return { url: raw };
    case "location": return { address: raw.trim() };
    default: return raw;
  }
}

export function encodeValue(col: BoardColumnShape, value: unknown): string {
  if (value === undefined || value === null) return "";
  switch (col.type) {
    case "dropdown":
    case "people": return Array.isArray(value) ? String(value[0] ?? "") : String(value);
    case "tags": return Array.isArray(value) ? value.join(", ") : String(value);
    case "checkbox": return value === true ? "true" : "false";
    case "date": return typeof value === "object" ? String((value as { date?: unknown }).date ?? "") : String(value);
    case "link": return typeof value === "object" ? String((value as { url?: unknown }).url ?? "") : String(value);
    case "location": return typeof value === "object" ? String((value as { address?: unknown }).address ?? "") : String(value);
    default: return String(value);
  }
}

/** The AI condition's field, offered first under both email triggers. */
export const REPLY_FIELD_OPTION: BlankOption = { value: REPLY_LABEL_FIELD, label: "AI reads it as", group: "Reply" };
export const REPLY_OP_OPTIONS: BlankOption[] = REPLY_FIELD_OPS.map((op) => ({ value: op, label: OP_LABELS[op] }));
/** "Engaged" (any label of someone still talking to the team), then the eleven labels in their order. */
export const REPLY_VALUE_OPTIONS: BlankOption[] = [
  { value: ENGAGED, label: ENGAGED_NAME },
  ...REPLY_LABELS.map((l) => ({ value: l, label: REPLY_LABEL_NAMES[l] })),
];

/**
 * An email rule's condition field: the AI's reading, then (with a lookup) the lookup's fields. A reply on an item has
 * an item, so its columns follow instead.
 */
export function mailConditionFieldOptions(board: BoardShape, trigger: "email_from_unknown" | "email_received", hasLookup: boolean): BlankOption[] {
  if (trigger === "email_received") {
    const cols = columnOptions(board, isComparable).map((o) => ({ ...o, group: o.group ?? "Columns" }));
    return [REPLY_FIELD_OPTION, ...cols];
  }
  return [REPLY_FIELD_OPTION, ...(hasLookup ? LOOKUP_FIELD_OPTIONS.map((o) => ({ ...o, group: "Lookup" })) : [])];
}

/** The email trigger's second blank: no lookup, or one of the team's sender lookups (Settings → Email). */
export const lookupSourceOptions = (board: BoardShape): BlankOption[] => [
  { value: "", label: "without a lookup" },
  ...(board.lookupSources ?? []).map((s) => ({ value: s.id, label: `and look them up in ${s.name}` })),
];

/** What a lookup condition looks at: the fields every lookup answers. A source's own field is typed in. */
export const LOOKUP_FIELD_OPTIONS: BlankOption[] = LOOKUP_FIELDS.map((f) => ({ value: `lookup.${f}`, label: `the lookup's ${f}` }));
export const lookupFieldValue = (typed: string) => (typed.startsWith("lookup.") ? typed : `lookup.${typed.trim()}`);
/** Interest is one of a fixed list, so "contains" is not offered for it. */
export const lookupOpsFor = (field: string | undefined): ConditionOp[] => (field === "lookup.interest" ? ["is", "is_not", "is_empty", "is_not_empty"] : [...LOOKUP_FIELD_OPS]);
export const INTEREST_OPTIONS: BlankOption[] = INTERESTS.map((i) => ({ value: i, label: INTEREST_LABELS[i] }));

/** The columns an email rule can fill on the item or the subitem it creates. */
export const valueColumns = (board: BoardShape, scope: "item" | "subitem"): BoardColumnShape[] => board.columns.filter((c) => c.scope === scope && isSettable(c));

/** A value's choices in an email rule: the column's own, with "the rule's creator" first for People. Null: typed in. */
export function mailValueOptions(col: BoardColumnShape, board: BoardShape): BlankOption[] | null {
  const own = valueOptions(col, board);
  return col.type === "people" ? [{ value: CREATOR, label: "the rule's creator" }, ...(own ?? [])] : own;
}

/** A picker's or typed string → the value saved in the rule. "creator" (People) and "today" (Date) are filled when the rule runs. */
export function decodeMailValue(col: BoardColumnShape, raw: string): unknown {
  if (raw === "") return undefined;
  if (col.type === "people" && raw === CREATOR) return CREATOR;
  if (col.type === "date" && raw.trim().toLowerCase() === TODAY) return TODAY;
  // A variable, such as {reply.follow_up}: the rule fills the day when it runs.
  if (col.type === "date" && raw.includes("{")) return raw.trim();
  const value = decodeValue(col, raw, "value");
  // A Numbers or Rating column takes a number, not a variable: anything else is no value.
  return typeof value === "number" && Number.isNaN(value) ? undefined : value;
}

export const encodeMailValue = (col: BoardColumnShape, value: unknown): string => (value === CREATOR || value === TODAY ? String(value) : encodeValue(col, value));

export const VARIABLE_HINT =
  "Text can use {sender.email}, {sender.name}, {lookup.company}, {lookup.title} and the like, and how the AI read the reply: {reply.label}, {reply.reason} and {reply.follow_up} (a day, for a Date column). {a | b} takes the first that isn't empty.";
/** A reply on an item: the reply's variables, for text, link and Date values, comments and messages. */
export const REPLY_VARIABLE_HINT =
  "Text can use how the AI read the reply: {reply.label}, {reply.reason} and {reply.follow_up} (a day, for a Date column), and {sender.email}, {sender.name} or {email.subject}.";

/** Column types whose value a reply on an item can fill from its variables (core's templates.ts isRunValue). */
const REPLY_VALUE_TYPES = new Set(["text", "long_text", "email", "phone", "link", "date"]);
export const takesReplyVariables = (col: BoardColumnShape) => REPLY_VALUE_TYPES.has(col.type);
