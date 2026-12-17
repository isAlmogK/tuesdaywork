import {
  type ActionType, allowedActionTypes, type ConditionOp, type FieldCondition, MAX_ACTIONS, MAX_CONDITIONS, REPLY_LABEL_FIELD, type RuleAction, type RuleShape, type Trigger,
  type TriggerType,
} from "@tuesday/core/automation-text";

// A rule being built in the sentence builder: every blank may still be empty.
export interface DraftTrigger {
  type: TriggerType | null;
  columnId?: string;
  to?: unknown;
  groupId?: string;
  offsetDays?: number;
  time?: string;
  every?: "week" | "day" | "hours";
  days?: number[];
  hours?: number;
  /** item_created: only items this form made. */
  formId?: string;
  /** moved_to_board: only items moved from this board. */
  fromBoardId?: string;
  /** email_from_unknown: the sender lookup, if any. */
  lookupSourceId?: string;
}
/**
 * `field` ("lookup.interest") in an email rule, which has no item to read, or "reply.label" (how the AI read the reply)
 * under either email trigger; `columnId` everywhere else.
 */
export interface DraftCondition { columnId?: string; field?: string; op?: ConditionOp; value?: unknown }
export interface DraftAction {
  type: ActionType | null;
  columnId?: string; value?: unknown; groupId?: string; person?: string; name?: string; body?: string; message?: string; url?: string;
  values?: Record<string, unknown>;
  /** create_item on another board, move_to_board. */
  boardId?: string;
  copyValues?: boolean;
  /** send_email. */
  to?: string; subject?: string;
}
export interface Draft { name: string; trigger: DraftTrigger; conditions: DraftCondition[]; actions: DraftAction[] }

export const emptyDraft = (): Draft => ({ name: "", trigger: { type: null }, conditions: [], actions: [{ type: null }] });

export const opNeedsValue = (op: ConditionOp | undefined) => op !== undefined && op !== "is_empty" && op !== "is_not_empty";
export const allowedActions = (trigger: TriggerType | null): ActionType[] => allowedActionTypes(trigger);

const filled = (v: unknown) => v !== undefined && v !== null && v !== "" && !(Array.isArray(v) && v.length === 0);

const REQUIRED: Record<ActionType, (keyof DraftAction)[]> = {
  set_column: ["columnId", "value"],
  move_to_group: ["groupId"],
  assign_person: ["columnId", "person"],
  create_item: ["groupId", "name"],
  create_subitem: ["name"],
  post_comment: ["body"],
  notify: ["person", "message"],
  webhook: ["url"],
  send_email: ["to", "subject", "body"],
  move_to_board: ["boardId", "groupId"],
  reply_summary: ["person"],
};

/** The blanks still empty, as paths like core's details.fields ("trigger.columnId", "actions.0.groupId"). Save waits for none. */
export function missingBlanks(d: Draft): string[] {
  const out: string[] = [];
  const need = (path: string, v: unknown) => {
    if (!filled(v)) out.push(path);
  };
  const t = d.trigger;
  need("trigger.type", t.type);
  if (t.type === "column_changed" || t.type === "date_arrives") need("trigger.columnId", t.columnId);
  if (t.type === "moved_to_group") need("trigger.groupId", t.groupId);
  if (t.type === "date_arrives") need("trigger.time", t.time);
  if (t.type === "schedule") {
    need("trigger.every", t.every);
    if (t.every === "week") need("trigger.days", t.days);
    if (t.every === "week" || t.every === "day") need("trigger.time", t.time);
    if (t.every === "hours") need("trigger.hours", t.hours);
  }
  const mail = t.type === "email_from_unknown";
  d.conditions.forEach((c, i) => {
    if (mail || c.field !== undefined) need(`conditions.${i}.field`, c.field);
    else need(`conditions.${i}.columnId`, c.columnId);
    need(`conditions.${i}.op`, c.op);
    if (opNeedsValue(c.op)) need(`conditions.${i}.value`, c.value);
  });
  if (d.actions.length === 0) out.push("actions");
  d.actions.forEach((a, i) => {
    need(`actions.${i}.type`, a.type);
    if (a.type) for (const field of REQUIRED[a.type]) need(`actions.${i}.${field}`, a[field]);
  });
  return out;
}

const isReplyCondition = (c: DraftCondition) => c.field === REPLY_LABEL_FIELD;

/**
 * Whether a trigger understands a condition. A schedule has no item and takes none. An email from someone new has no
 * item yet: only the AI's reading (its lookup conditions need a lookup, which a new trigger doesn't have yet). A reply on
 * an item takes the AI's reading and column conditions; every other trigger only column conditions.
 */
function keepsCondition(type: TriggerType, c: DraftCondition): boolean {
  if (type === "schedule") return false;
  if (type === "email_from_unknown") return isReplyCondition(c);
  if (type === "email_received") return isReplyCondition(c) || c.field === undefined;
  return c.field === undefined;
}

/**
 * A new trigger type starts with its defaults. A schedule has no item and an email rule has none yet: conditions they
 * can't check go, and actions they can't run reset. Leaving the email trigger drops what only it understands.
 */
export function setTriggerType(d: Draft, type: TriggerType): Draft {
  const trigger: DraftTrigger = type === "date_arrives" ? { type, offsetDays: 0, time: "09:00" }
    : type === "schedule" ? { type, every: "week", days: [1], time: "09:00" }
    : { type };
  const allowed = allowedActionTypes(type);
  const mail = type === "email_from_unknown";
  const wasMail = d.trigger.type === "email_from_unknown";
  return {
    ...d,
    trigger,
    // An empty condition line ({}) is kept wherever a column condition is.
    conditions: d.conditions.filter((c) => keepsCondition(type, c)),
    actions: d.actions.map((a) => {
      if (a.type && !allowed.includes(a.type)) return { type: null };
      // An email rule creates its item on this board.
      if (mail && a.type === "create_item" && a.boardId) return { type: a.type, name: a.name };
      // Values with {sender.…} and {lookup.…} mean nothing to another trigger.
      if (wasMail && !mail && a.values) {
        const { values: _, ...rest } = a;
        return rest;
      }
      // A schedule has no item to copy values from.
      if ((type === "schedule" || mail) && a.copyValues) {
        const { copyValues: _, ...rest } = a;
        return rest;
      }
      return a;
    }),
  };
}

/** The email trigger's lookup. Lookup conditions need one, so clearing it removes them; the AI's reading stays. */
export function setLookupSource(d: Draft, sourceId: string): Draft {
  if (sourceId) return { ...d, trigger: { type: d.trigger.type, lookupSourceId: sourceId } };
  return { ...d, trigger: { type: d.trigger.type }, conditions: d.conditions.filter(isReplyCondition) };
}

export const canAddCondition = (d: Draft) => d.trigger.type !== null && d.trigger.type !== "schedule" && d.conditions.length < MAX_CONDITIONS;

/**
 * The line "and only if…" adds. An email from someone new without a lookup can only ask how the AI read it, so that
 * line starts as "AI reads it as is ▢"; elsewhere it starts empty.
 */
export function newCondition(d: Draft): DraftCondition {
  return d.trigger.type === "email_from_unknown" && !d.trigger.lookupSourceId ? { field: REPLY_LABEL_FIELD, op: "is" } : {};
}
export const canAddAction = (d: Draft) => d.actions.length < MAX_ACTIONS;

function toTrigger(t: DraftTrigger): Trigger {
  switch (t.type) {
    case "item_created":
      return t.formId ? { type: t.type, formId: t.formId } : { type: t.type };
    case "subitems_done":
    case "comment_added":
      return { type: t.type };
    case "moved_to_board":
      return t.fromBoardId ? { type: t.type, fromBoardId: t.fromBoardId } : { type: t.type };
    case "column_changed":
      return { type: t.type, columnId: t.columnId!, ...(t.to !== undefined ? { to: t.to } : {}) };
    case "moved_to_group":
      return { type: t.type, groupId: t.groupId! };
    case "date_arrives":
      return { type: t.type, columnId: t.columnId!, offsetDays: t.offsetDays ?? 0, time: t.time! };
    case "schedule":
      if (t.every === "hours") return { type: "schedule", every: "hours", hours: t.hours! };
      if (t.every === "day") return { type: "schedule", every: "day", time: t.time! };
      return { type: "schedule", every: "week", days: [...(t.days ?? [])].sort((a, b) => a - b), time: t.time! };
    case "email_from_unknown":
      return t.lookupSourceId ? { type: t.type, lookup: { sourceId: t.lookupSourceId } } : { type: t.type };
    case "email_received":
      return { type: t.type };
    default:
      throw new Error("Pick what starts the rule");
  }
}

function toAction(a: DraftAction): RuleAction {
  // A value added in the builder and left empty is not saved.
  const kept = Object.entries(a.values ?? {}).filter(([, v]) => filled(v) && !(typeof v === "object" && v !== null && "url" in v && !filled((v as { url?: unknown }).url)));
  const values = kept.length ? { values: Object.fromEntries(kept) } : {};
  switch (a.type) {
    case "set_column": return { type: a.type, columnId: a.columnId!, value: a.value };
    case "move_to_group": return { type: a.type, groupId: a.groupId! };
    case "assign_person": return { type: a.type, columnId: a.columnId!, person: a.person! };
    case "create_item":
      return { type: a.type, groupId: a.groupId!, name: a.name!, ...values, ...(a.boardId ? { boardId: a.boardId } : {}), ...(a.copyValues ? { copyValues: true } : {}) };
    case "create_subitem": return { type: a.type, name: a.name!, ...values };
    case "post_comment": return { type: a.type, body: a.body! };
    case "notify": return { type: a.type, person: a.person!, message: a.message! };
    case "webhook": return { type: a.type, url: a.url! };
    case "send_email": return { type: a.type, to: a.to!, subject: a.subject!, body: a.body! };
    case "move_to_board": return { type: a.type, boardId: a.boardId!, groupId: a.groupId! };
    case "reply_summary": return { type: a.type, person: a.person! };
    default: throw new Error("Pick what the rule does");
  }
}

/** The automations.create / automations.update fields for a draft with no blanks left. */
export function toRuleInput(d: Draft): RuleShape {
  if (missingBlanks(d).length > 0) throw new Error("The rule has unfilled blanks");
  return {
    name: d.name.trim(),
    trigger: toTrigger(d.trigger),
    conditions: d.conditions.map((c) => (
      c.field !== undefined
        // A lookup or AI condition's operator comes from its picker and its value is typed or picked text.
        ? { field: c.field, op: c.op as FieldCondition["op"], ...(opNeedsValue(c.op) ? { value: String(c.value) } : {}) }
        : { columnId: c.columnId!, op: c.op!, ...(opNeedsValue(c.op) ? { value: c.value } : {}) })),
    actions: d.actions.map(toAction),
  };
}

const fromTrigger = (t: Trigger): DraftTrigger =>
  t.type === "email_from_unknown" ? { type: t.type, ...(t.lookup ? { lookupSourceId: t.lookup.sourceId } : {}) } : { ...t };

export const fromRule = (rule: RuleShape): Draft => ({
  name: rule.name,
  trigger: fromTrigger(rule.trigger),
  conditions: rule.conditions.map((c) => ({ ...c })),
  actions: rule.actions.map((a) => ({ ...a })),
});

/** automations.create and .update fail with details.fields: { path: message }; the builder shows each next to its blank. */
export function fieldErrorsOf(details: unknown): Record<string, string> {
  const fields = (details as { fields?: unknown } | null | undefined)?.fields;
  if (typeof fields !== "object" || fields === null) return {};
  return Object.fromEntries(Object.entries(fields).filter((e): e is [string, string] => typeof e[1] === "string"));
}

/** JSON with sorted keys and undefined fields dropped, so two drafts with the same blanks compare equal. */
function stable(value: unknown): string {
  return JSON.stringify(value, (_key, v: unknown) =>
    v && typeof v === "object" && !Array.isArray(v)
      ? Object.fromEntries(Object.entries(v as Record<string, unknown>).sort(([a], [b]) => a.localeCompare(b)))
      : v);
}

/** Whether the editor's draft differs from where it started: closing then asks before discarding. */
export const isDirty = (a: Draft, b: Draft) => stable(a) !== stable(b);
