import { randomUUID } from "node:crypto";
import { z } from "zod";
import { ROLLUP_FUNCTIONS, parseTimestamp } from "../computed/index.ts";
import { PHONE_PATTERN } from "../form-text.ts";

export const COLUMN_TYPES = [
  "status", "priority", "dropdown", "tags", "text", "long_text", "link", "email", "phone",
  "numbers", "rating", "progress", "date", "timeline", "people", "checkbox", "item_id", "files", "doc", "location",
  "rollup", "formula", "created", "last_updated", "goal",
] as const;
export type ColumnType = (typeof COLUMN_TYPES)[number];

export const LabelSchema = z.object({ id: z.string(), name: z.string().min(1), color: z.string() });
export type Label = z.infer<typeof LabelSchema>;

export const NUMBER_SUMMARIES = ["sum", "avg", "min", "max", "count", "none"] as const;
export const MIN_COLUMN_WIDTH = 80;
export const MAX_COLUMN_WIDTH = 600;
/** A Files cell lists up to this many file ids. */
export const MAX_FILES_PER_CELL = 50;
/** A Doc cell lists up to this many doc ids. */
export const MAX_DOCS_PER_CELL = 20;

// Every type can store its table width in pixels (drag to resize).
const width = z.number().int().min(MIN_COLUMN_WIDTH).max(MAX_COLUMN_WIDTH).optional();

// doneLabelIds lists the labels that count as done ([] means none). doneLabelId is the older single-label form, still
// accepted; doneLabelIds wins when both are stored.
const labelFields = { width, labels: z.array(LabelSchema), doneLabelId: z.string().optional(), doneLabelIds: z.array(z.string()).optional() };
type LabelFields = { labels: Label[]; doneLabelId?: string; doneLabelIds?: string[] };
const doneIsALabel = (s: LabelFields) => s.doneLabelId === undefined || s.labels.some((l) => l.id === s.doneLabelId);
const doneError = { message: "doneLabelId must be the id of one of this column's labels", path: ["doneLabelId"] };
const doneAreLabels = (s: LabelFields) => s.doneLabelIds === undefined || s.doneLabelIds.every((id) => s.labels.some((l) => l.id === id));
const doneListError = { message: "doneLabelIds must be ids of this column's labels", path: ["doneLabelIds"] };
const LabelSettings = z.object(labelFields).refine(doneIsALabel, doneError).refine(doneAreLabels, doneListError);
// Status only: holdLabelIds lists the labels that count as on hold in My Work ([] means none; absent: the default names).
const StatusSettings = z.object({ ...labelFields, holdLabelIds: z.array(z.string()).optional() })
  .refine(doneIsALabel, doneError).refine(doneAreLabels, doneListError).refine(
    (s) => s.holdLabelIds === undefined || s.holdLabelIds.every((id) => s.labels.some((l) => l.id === id)),
    { message: "holdLabelIds must be ids of this column's labels", path: ["holdLabelIds"] },
  );
const DropdownSettings = z.object({ width, options: z.array(LabelSchema), multiple: z.boolean() });
const NumberSettings = z.object({
  width,
  unit: z.string().max(20),
  unitPosition: z.enum(["left", "right"]),
  decimals: z.number().int().min(0).max(4).optional(),
  summary: z.enum(NUMBER_SUMMARIES),
});
// Types that kept any extra keys before Plan 2c still do (passthrough), so no stored setting is lost.
/** Place in the order My Work reads a board's dates (myWorkDateColumns in my-work/assignment.ts); unset: not read. */
const myWorkDateRank = z.number().int().min(1).max(100).optional();
const DateSettings = z.object({ width, includeTime: z.boolean(), highlightOverdue: z.boolean(), myWorkDateRank }).passthrough();
// defaultToCreator: a new item made without a value here gets the person who creates it (creatorValues in actions/items.ts).
const PeopleSettings = z.object({
  width, multiple: z.boolean(), countsForMyWork: z.boolean().optional(), defaultToCreator: z.boolean().optional(),
}).passthrough();
const RatingSettings = z.object({ width, max: z.number().int().min(5).max(10) }).passthrough();
const TimelineSettings = z.object({ width, showDuration: z.boolean(), myWorkDateRank }).passthrough();
const Plain = z.object({ width }).passthrough();
// Rollup and Formula show numbers with these (unset: Rollup uses its source numbers column's). summary is how a
// group's line brings the items' numbers together (unset: an avg, min or max rollup keeps its function, the rest sum).
const numberFormat = {
  unit: z.string().max(20).optional(),
  unitPosition: z.enum(["left", "right"]).optional(),
  decimals: z.number().int().min(0).max(4).optional(),
  summary: z.enum(NUMBER_SUMMARIES).optional(),
};
// sourceColumnId and the function's fit to it are checked against the board in columns.create / columns.update.
const RollupSettings = z.object({ width, sourceColumnId: z.string().optional(), function: z.enum(ROLLUP_FUNCTIONS), ...numberFormat });
// The expression's references are checked (and stored as column ids) in columns.create / columns.update.
const FormulaSettings = z.object({ width, expression: z.string().max(2000), ...numberFormat });
/** Created / Last updated: a written value sets the item's created_at / updated_at (see splitTimestamps). */
const timestampValue = z.string().transform((s, ctx) => {
  const iso = parseTimestamp(s);
  if (iso === null) {
    ctx.addIssue({ code: "custom", message: "Use a date-time like 2024-08-27T14:40:10Z, 2024-08-27 14:40:10 UTC or 2024-08-27" });
    return z.NEVER;
  }
  return iso;
});

/** How a Goal cell measures its goal (spec 2026-12-20-tuesday-goals-board-design). targets reads the goal's subitems'
 *  own Goal cells (its targets); subitems and targets are for a top-level item only. */
export const GOAL_KINDS = ["board_done", "count", "sum", "item", "subitems", "targets", "manual"] as const;
export type GoalKind = (typeof GOAL_KINDS)[number];
/** The statuses a person can set on a goal by hand; absent means automatic. */
export const GOAL_STATUSES = ["on_track", "behind", "achieved", "dropped"] as const;
/** The source column types a goal's `where` can narrow by, and the types a `sum` can add up. */
export const GOAL_WHERE_TYPES: ReadonlySet<string> = new Set(["status", "priority", "dropdown", "checkbox"]);
export const GOAL_SUM_TYPES: ReadonlySet<string> = new Set(["numbers", "rating"]);
const GOAL_TARGET_KINDS: ReadonlySet<string> = new Set(["count", "sum", "manual"]);

const goalNumber = z.number().finite();
// Status and Priority take label ids, Dropdown option ids (any of them matches), Checkbox checked: true. The column's
// type and the ids are checked against the source board in checkGoalRefs (actions/goals.ts).
const GoalWhereSchema = z.object({
  columnId: z.uuid(),
  values: z.array(z.string().min(1)).min(1).max(50).optional(),
  checked: z.literal(true).optional(),
}).refine((w) => (w.values === undefined) !== (w.checked === undefined), { message: "A where takes values (Status, Priority or Dropdown) or checked: true (Checkbox)" });
const GoalMeasureSchema = z.discriminatedUnion("kind", [
  z.object({ kind: z.literal("board_done"), boardId: z.uuid(), groupId: z.uuid().optional() }),
  z.object({ kind: z.literal("count"), boardId: z.uuid(), groupId: z.uuid().optional(), where: GoalWhereSchema.optional() }),
  z.object({ kind: z.literal("sum"), boardId: z.uuid(), groupId: z.uuid().optional(), columnId: z.uuid(), where: GoalWhereSchema.optional() }),
  z.object({ kind: z.literal("item"), itemId: z.uuid(), where: GoalWhereSchema.optional() }),
  z.object({ kind: z.literal("subitems") }),
  z.object({ kind: z.literal("targets") }),
  z.object({ kind: z.literal("manual"), current: goalNumber }),
]);
/** A Goal cell: how the goal is measured, never its result (goals.progress works that out). */
export const GoalValueSchema = z.object({
  measure: GoalMeasureSchema,
  target: goalNumber.optional(),
  start: goalNumber.optional(),
  unit: z.string().trim().max(12).optional(),
  unitPosition: z.enum(["left", "right"]).optional(),
  status: z.enum(GOAL_STATUSES).optional(),
}).superRefine((v, ctx) => {
  const kind = v.measure.kind;
  if (GOAL_TARGET_KINDS.has(kind)) {
    if (v.target === undefined) ctx.addIssue({ code: "custom", path: ["target"], message: `A ${kind} goal needs a target` });
    else if (v.target === (v.start ?? 0)) ctx.addIssue({ code: "custom", path: ["target"], message: "The target must differ from the start" });
  } else {
    if (v.target !== undefined) ctx.addIssue({ code: "custom", path: ["target"], message: `A ${kind} goal sets its own target; leave target out` });
    if (v.start !== undefined) ctx.addIssue({ code: "custom", path: ["start"], message: `A ${kind} goal starts at 0; leave start out` });
  }
  if (v.unit !== undefined && kind !== "manual") ctx.addIssue({ code: "custom", path: ["unit"], message: "Only a manual goal takes a unit (a sum uses its column's)" });
});
export type GoalValue = z.infer<typeof GoalValueSchema>;
export type GoalWhere = z.infer<typeof GoalWhereSchema>;

const label = (name: string, color: string): Label => ({ id: randomUUID(), name, color });
const isoDate = z.iso.date();

export interface ColumnTypeDef {
  settings: z.ZodType;
  value: z.ZodType | null;
  defaultSettings(): Record<string, unknown>;
}

export const columnTypes: Record<ColumnType, ColumnTypeDef> = {
  status: {
    settings: StatusSettings,
    value: z.string(),
    defaultSettings: () => {
      // The owner's set (2026-12-17), the same on every new board. Also the label picker's and the Kanban lanes' order.
      const done = label("Done", "green");
      const labels = [label("To Do", "blue"), label("In Progress", "orange"), label("Stuck", "red"), label("Backlog", "gray"), done];
      return { labels, doneLabelId: done.id };
    },
  },
  priority: {
    settings: LabelSettings,
    value: z.string(),
    defaultSettings: () => ({ labels: [label("Critical", "red"), label("High", "orange"), label("Medium", "blue"), label("Low", "gray")] }),
  },
  dropdown: { settings: DropdownSettings, value: z.array(z.string()).max(50), defaultSettings: () => ({ options: [], multiple: true }) },
  tags: { settings: Plain, value: z.array(z.string().min(1).max(40)).max(30), defaultSettings: () => ({}) },
  text: { settings: Plain, value: z.string().max(2000), defaultSettings: () => ({}) },
  long_text: { settings: Plain, value: z.string().max(100_000), defaultSettings: () => ({}) },
  link: { settings: Plain, value: z.object({ url: z.url({ protocol: /^https?$/ }), text: z.string().max(200).optional() }), defaultSettings: () => ({}) },
  email: { settings: Plain, value: z.email(), defaultSettings: () => ({}) },
  phone: { settings: Plain, value: z.string().regex(PHONE_PATTERN, "Phone must be digits, spaces, +, -, (, ), with an optional extension like ext 2"), defaultSettings: () => ({}) },
  numbers: { settings: NumberSettings, value: z.number().finite(), defaultSettings: () => ({ unit: "", unitPosition: "right", summary: "sum" }) },
  // The column's max (5–10) is checked in validateValues.
  rating: { settings: RatingSettings, value: z.number().int().min(0).max(10), defaultSettings: () => ({ max: 5 }) },
  progress: { settings: Plain, value: null, defaultSettings: () => ({}) },
  date: {
    settings: DateSettings,
    value: z.object({ date: isoDate, time: z.string().regex(/^\d{2}:\d{2}$/).optional() }),
    defaultSettings: () => ({ includeTime: false, highlightOverdue: true }),
  },
  timeline: {
    settings: TimelineSettings,
    value: z.object({ from: isoDate, to: isoDate }).refine((v) => v.from <= v.to, { message: "Timeline 'from' must be on or before 'to'" }),
    defaultSettings: () => ({ showDuration: false }),
  },
  people: { settings: PeopleSettings, value: z.array(z.string()).max(50), defaultSettings: () => ({ multiple: true }) },
  checkbox: { settings: Plain, value: z.boolean(), defaultSettings: () => ({}) },
  item_id: { settings: Plain, value: null, defaultSettings: () => ({}) },
  // Uploaded file ids. Only files.create, files.upload and files.delete change it (validateValues refuses writes).
  files: { settings: Plain, value: z.array(z.uuid()).max(MAX_FILES_PER_CELL), defaultSettings: () => ({}) },
  // Doc ids of this account. items.create/update and My Work also check each new id is a live doc (checkDocIds).
  doc: {
    settings: Plain,
    value: z.array(z.uuid()).max(MAX_DOCS_PER_CELL)
      .refine((ids) => new Set(ids).size === ids.length, { message: "A doc can be in a cell only once" }),
    defaultSettings: () => ({}),
  },
  // An address, with coordinates when it came from locations.search (or an agent sent them).
  location: {
    settings: Plain,
    value: z.object({
      address: z.string().trim().min(1).max(500),
      lat: z.number().min(-90).max(90).optional(),
      lng: z.number().min(-180).max(180).optional(),
    }).refine((v) => (v.lat === undefined) === (v.lng === undefined), { message: "Send lat and lng together, or neither" }),
    defaultSettings: () => ({}),
  },
  // Computed in the board from the item's subitems (@tuesday/core/computed).
  rollup: { settings: RollupSettings, value: null, defaultSettings: () => ({ function: "sum" }) },
  // Computed in the board from the item's other columns (@tuesday/core/computed).
  formula: { settings: FormulaSettings, value: null, defaultSettings: () => ({ expression: "" }) },
  created: { settings: Plain, value: timestampValue, defaultSettings: () => ({}) },
  last_updated: { settings: Plain, value: timestampValue, defaultSettings: () => ({}) },
  // A goal's definition (item scope only). items.create/update and My Work also check its ids (checkGoalRefs).
  goal: { settings: Plain, value: GoalValueSchema, defaultSettings: () => ({}) },
};

/** Column types whose written value is the item's created_at / updated_at, never stored in values. */
export const TIMESTAMP_TYPES: ReadonlySet<string> = new Set(["created", "last_updated"]);

export function isColumnType(type: string): type is ColumnType {
  return (COLUMN_TYPES as readonly string[]).includes(type);
}

/**
 * Validates a column's settings: the input merged over the column's stored settings (none for a new column), and a key
 * sent as null is removed (for example doneLabelId or decimals). Sending doneLabelIds also removes doneLabelId. A partial update such as `{ width: 200 }` keeps the
 * stored labels and their ids. The type's defaults only fill keys the stored settings lack: every key on a new column,
 * and on a column saved before Plan 2c the keys 2c added (unitPosition, summary, multiple, max...). They never replace
 * a stored key, so an update can't swap stored labels for new default ones.
 */
export function parseSettings(type: ColumnType, settings: unknown, stored: Record<string, unknown> = {}): Record<string, unknown> {
  const def = columnTypes[type];
  const input = (settings as Record<string, unknown> | null | undefined) ?? {};
  const merged: Record<string, unknown> = { ...def.defaultSettings(), ...stored, ...input };
  for (const [key, value] of Object.entries(input)) if (value === null) delete merged[key];
  // Setting the done list replaces the older single done label.
  if (Array.isArray(input.doneLabelIds)) delete merged.doneLabelId;
  if (!("doneLabelId" in stored) && !("doneLabelId" in input) && Array.isArray(merged.labels)
    && !(merged.labels as { id: string }[]).some((l) => l.id === merged.doneLabelId)) delete merged.doneLabelId;
  return def.settings.parse(merged) as Record<string, unknown>;
}
