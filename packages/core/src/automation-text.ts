// Automation rule types, limits and the plain-English sentence for a rule. No imports on purpose: the web app's Client
// Components import this at runtime through `@tuesday/core/automation-text` (like `@tuesday/core/appearance`).

export const TRIGGER_TYPES = [
  "item_created", "column_changed", "moved_to_group", "subitems_done", "comment_added", "date_arrives", "schedule", "moved_to_board", "email_from_unknown",
  "email_received",
] as const;
export type TriggerType = (typeof TRIGGER_TYPES)[number];
export const ACTION_TYPES = [
  "set_column", "move_to_group", "assign_person", "create_item", "create_subitem", "post_comment", "notify", "webhook", "send_email", "move_to_board",
  "reply_summary",
] as const;
export type ActionType = (typeof ACTION_TYPES)[number];
/** What a rule with an item can do: everything but the replies summary, which runs on a schedule. */
export const ITEM_ACTION_TYPES = ACTION_TYPES.filter((t) => t !== "reply_summary");
export const CONDITION_OPS = ["is", "is_not", "is_empty", "is_not_empty", "contains", "before", "after"] as const;
export type ConditionOp = (typeof CONDITION_OPS)[number];
/** Schedule rules have no item, so only these actions make sense. */
export const SCHEDULE_ACTION_TYPES = ["create_item", "notify", "webhook", "send_email", "reply_summary"] as const satisfies readonly ActionType[];
/** An email rule has no item until it creates one, so only these actions make sense. */
export const MAIL_ACTION_TYPES = ["create_item", "create_subitem", "notify", "webhook"] as const satisfies readonly ActionType[];
/** What a condition on a lookup field can ask. */
export const LOOKUP_FIELD_OPS = ["is", "is_not", "is_empty", "is_not_empty", "contains"] as const satisfies readonly ConditionOp[];
/** The fields every lookup answers with. A source may add its own under `fields`, read as `lookup.<name>`. */
export const LOOKUP_FIELDS = ["firstName", "lastName", "name", "company", "title", "website", "phone", "linkedin", "campaign", "interest"] as const;
export const INTERESTS = ["interested", "not_interested", "out_of_office", "wrong_person", "unsubscribed", "meeting_booked", "other"] as const;
export type Interest = (typeof INTERESTS)[number];
export const INTEREST_LABELS: Record<Interest, string> = {
  interested: "interested", not_interested: "not interested", out_of_office: "out of office", wrong_person: "wrong person",
  unsubscribed: "unsubscribed", meeting_booked: "meeting booked", other: "other",
};
/** How the team's AI reads a received email (src/mailbox/label.ts). A received message with no label yet counts as needs_look. */
export const REPLY_LABELS = [
  "hot", "interested", "question", "not_now", "referral", "needs_look", "not_interested", "remove_me", "out_of_office", "auto_reply", "not_relevant",
] as const;
export type ReplyLabel = (typeof REPLY_LABELS)[number];
/** Labels of a person who still talks to the team: these stay in Needs you. */
export const ENGAGED_LABELS = ["hot", "interested", "question", "not_now", "referral", "needs_look"] as const satisfies readonly ReplyLabel[];
export const REPLY_LABEL_NAMES: Record<ReplyLabel, string> = {
  hot: "Hot", interested: "Interested", question: "Question", not_now: "Not now", referral: "Referral", needs_look: "Needs a look",
  not_interested: "Not interested", remove_me: "Asked to be removed", out_of_office: "Out of office", auto_reply: "Auto-reply", not_relevant: "Not relevant",
};
/** Whether a label keeps the conversation in Needs you. No label yet (null) counts as Needs a look, which is engaged. */
export function isEngaged(label: string | null | undefined): boolean {
  return label == null || (ENGAGED_LABELS as readonly string[]).includes(label);
}
/** The field a condition reads how the AI labelled a reply with. */
export const REPLY_LABEL_FIELD = "reply.label";
/** What a reply.label condition can ask. */
export const REPLY_FIELD_OPS = ["is", "is_not"] as const satisfies readonly ConditionOp[];
/** A reply.label condition's value for any of the engaged labels. */
export const ENGAGED = "engaged";
export const ENGAGED_NAME = "Engaged";
/** How the team's AI read a reply, as an email rule's event carries it (followUp: an ISO day or null). */
export interface ReplyReading { label: ReplyLabel; reason: string; followUp: string | null }
/** True when a reply.label condition holds for this label. */
export function replyLabelIs(label: ReplyLabel, value: string): boolean {
  return value === ENGAGED ? isEngaged(label) : label === value;
}

/**
 * The replies summary's Inbox text: "Pipeline: 5 replies. 2 hot, 1 question, 2 not interested (No budget; Has a vendor)."
 * Labels in the order of REPLY_LABELS, those with no replies left out; up to three reasons, after not interested.
 */
export function summaryText(board: string, counts: Partial<Record<ReplyLabel, number>>, reasons: string[]): string {
  const n = REPLY_LABELS.reduce((sum, l) => sum + (counts[l] ?? 0), 0);
  const parts = REPLY_LABELS.filter((l) => (counts[l] ?? 0) > 0).map((l) => {
    const part = `${counts[l]} ${REPLY_LABEL_NAMES[l].toLowerCase()}`;
    const why = l === "not_interested" ? reasons.map((r) => r.trim()).filter(Boolean).slice(0, 3) : [];
    return why.length ? `${part} (${why.join("; ")})` : part;
  });
  return `${board}: ${n === 1 ? "1 reply" : `${n} replies`}.${parts.length ? ` ${parts.join(", ")}.` : ""}`;
}

/** An email rule must put this in an Email column, so the sender's mail lands on the item it creates. */
export const SENDER_EMAIL = "{sender.email}";
/** How the AI read the reply: the label's name, its reason and the follow-up day (an ISO date, or nothing). */
export const REPLY_VARIABLES = ["reply.label", "reply.reason", "reply.follow_up"] as const;
export const MAIL_VARIABLES: string[] = ["sender.email", "sender.name", "sender.domain", "email.subject", "mailbox", ...REPLY_VARIABLES, ...LOOKUP_FIELDS.map((f) => `lookup.${f}`)];

export const MAX_CONDITIONS = 10;
export const MAX_ACTIONS = 10;
/** A change made by an automation carries its depth; a run past this depth is recorded as chain_limit. */
export const MAX_CHAIN_DEPTH = 3;
/** assign_person's person: the item's creator. */
export const CREATOR = "creator";
/** A date condition's value: the current day in the team's time zone. */
export const TODAY = "today";
export const CREATOR_LEFT = "The person who made this rule left the team";
export const EMAIL_NOT_SET_UP = "Email isn't set up on this server";
export const EMAIL_LIMIT_REACHED = "Email limit reached";
/**
 * Outside addresses a trial's rules may email in 24 hours, across every trial team one person made: a trial needs no
 * card, and these go out from Tuesday's own address.
 */
export const TRIAL_EMAILS_PER_DAY = 20;
export const TRIAL_EMAIL_LIMIT_REACHED = `A trial can email ${TRIAL_EMAILS_PER_DAY} outside addresses a day. A plan removes this limit.`;
/** Emails a team's automations may send in any hour. */
export const MAX_EMAILS_PER_HOUR = 50;
/** The longest email address send_email takes. */
export const MAX_EMAIL_LENGTH = 254;
/** Weekday names, Monday first: a schedule's days are 1 (Monday) to 7 (Sunday). */
export const WEEKDAYS = ["Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday", "Sunday"] as const;

export interface ScheduleTrigger { type: "schedule"; every: "week" | "day" | "hours"; days?: number[]; time?: string; hours?: number }
export type Trigger =
  | { type: "item_created"; formId?: string }
  | { type: "column_changed"; columnId: string; to?: unknown }
  | { type: "moved_to_group"; groupId: string }
  | { type: "subitems_done" }
  | { type: "comment_added" }
  | { type: "date_arrives"; columnId: string; offsetDays: number; time: string }
  | ScheduleTrigger
  | { type: "moved_to_board"; fromBoardId?: string }
  /** Mail from an address that is on no item of the board. lookup: go on only when this source knows the sender. */
  | { type: "email_from_unknown"; lookup?: { sourceId: string } }
  /** A received email on an item of this board, once the AI has read it. Its reply.label conditions are in the rule's conditions. */
  | { type: "email_received" };

export interface ColumnCondition { columnId: string; op: ConditionOp; value?: unknown }
/**
 * A condition on what the lookup answered: field is `lookup.interest`, `lookup.company`, or `lookup.<a source's own field>`.
 * Or on how the AI read a reply: field `reply.label`, op is or is_not, value a label or "engaged".
 */
export interface FieldCondition { field: string; op: (typeof LOOKUP_FIELD_OPS)[number]; value?: string }
export type Condition = ColumnCondition | FieldCondition;
export const isFieldCondition = (c: Condition): c is FieldCondition => "field" in c;

export type RuleAction =
  | { type: "set_column"; columnId: string; value: unknown }
  | { type: "move_to_group"; groupId: string }
  | { type: "assign_person"; columnId: string; person: string }
  | { type: "create_item"; groupId: string; name: string; values?: Record<string, unknown>; boardId?: string; copyValues?: boolean }
  | { type: "create_subitem"; name: string; values?: Record<string, unknown> }
  | { type: "post_comment"; body: string }
  | { type: "notify"; person: string; message: string }
  | { type: "webhook"; url: string }
  | { type: "send_email"; to: string; subject: string; body: string }
  | { type: "move_to_board"; boardId: string; groupId: string }
  /** Schedules only: an Inbox entry counting the board's replies since the last run. person: a user id or "creator" (the rule's). */
  | { type: "reply_summary"; person: string };

export interface RuleShape { name: string; trigger: Trigger; conditions: Condition[]; actions: RuleAction[] }

export interface BoardColumnShape { id: string; title: string; type: string; scope: "item" | "subitem"; settings: Record<string, unknown> }
/** Another board of the team, for cross-board actions and their sentences. */
export interface TeamBoardShape { id: string; name: string; groups: { id: string; name: string }[]; columns: BoardColumnShape[] }
export interface BoardShape {
  /** This board's id; a create_item on it reads as "in <group>", without "on <board>". */
  id?: string;
  name: string;
  columns: BoardColumnShape[];
  groups: { id: string; name: string }[];
  members: { userId: string; name: string }[];
  /** The team's live boards (this one included). Absent: other boards aren't judged. */
  boards?: TeamBoardShape[];
  /** This board's forms. Absent: forms aren't judged. */
  forms?: { id: string; title: string }[];
  /** The team's sender lookups, for an email rule's sentence and problems. Absent: lookups aren't judged. */
  lookupSources?: { id: string; name: string; kind: string; status: string }[];
}

export function allowedActionTypes(trigger: TriggerType | null): ActionType[] {
  if (trigger === "schedule") return [...SCHEDULE_ACTION_TYPES];
  if (trigger === "email_from_unknown") return [...MAIL_ACTION_TYPES];
  return [...ITEM_ACTION_TYPES];
}

export interface LookupFields {
  firstName: string; lastName: string; name: string; company: string; title: string; website: string; phone: string; linkedin: string;
  campaign: string; interest: string; fields: Record<string, string>;
}

/** The variables an email rule can use, keyed by lower-cased name: `sender.email`, `lookup.company`, `lookup.<field>`… */
export function mailVariables(input: {
  sender: { address: string; name: string }; subject: string; mailbox: string; lookup?: LookupFields | null; reply?: ReplyReading | null;
}): Record<string, string> {
  const address = input.sender.address.trim().toLowerCase();
  const out: Record<string, string> = {
    "sender.email": address,
    "sender.name": input.sender.name.trim(),
    "sender.domain": address.includes("@") ? address.slice(address.lastIndexOf("@") + 1) : "",
    "email.subject": input.subject,
    mailbox: input.mailbox,
  };
  if (input.reply) {
    out["reply.label"] = REPLY_LABEL_NAMES[input.reply.label] ?? "";
    out["reply.reason"] = input.reply.reason;
    out["reply.follow_up"] = input.reply.followUp ?? "";
  }
  if (input.lookup) {
    // A source's own fields first, so they can't replace a standard one.
    for (const [name, value] of Object.entries(input.lookup.fields)) out[`lookup.${name.trim().toLowerCase()}`] = value;
    for (const field of LOOKUP_FIELDS) out[`lookup.${field.toLowerCase()}`] = input.lookup[field];
  }
  return out;
}

const KNOWN_MAIL = new Set(MAIL_VARIABLES.map((v) => v.toLowerCase()));
/** True for the names an email rule can fill: the fixed ones, and any `lookup.<field>`. */
export function isMailVariable(name: string): boolean {
  const key = name.trim().toLowerCase();
  return KNOWN_MAIL.has(key) || (key.startsWith("lookup.") && key.length > "lookup.".length);
}

/** Every name inside `{…}`, fallbacks included: "{a | b} {c}" gives a, b, c. */
export function variablesIn(text: string): string[] {
  return [...text.matchAll(/\{([^{}]+)\}/g)].flatMap((m) => m[1]!.split("|").map((part) => part.trim()));
}

/**
 * `{item}` becomes the item's name, `{board}` the board's name and `{Column title}` (any case) that column's value as
 * text, when `columns` (keyed by lower-cased title) has it. With `mail` (an email rule), `{sender.email}`,
 * `{lookup.company}` and the like are filled, and one the lookup didn't answer is empty. `{a | b}` takes the first
 * name that has a value. Unknown names stay as they are.
 */
export function fillTemplate(text: string, vars: { item: string; board: string; columns?: Record<string, string>; mail?: Record<string, string> }): string {
  const one = (name: string): string | undefined => {
    const key = name.trim().toLowerCase();
    if (key === "item") return vars.item;
    if (key === "board") return vars.board;
    if (vars.mail) {
      if (Object.hasOwn(vars.mail, key)) return vars.mail[key];
      if (isMailVariable(key)) return "";
    }
    return vars.columns?.[key];
  };
  return text.replace(/\{([^{}]+)\}/g, (match, inner: string) => {
    const parts = inner.split("|");
    if (parts.length === 1) return one(inner) ?? match;
    const found = parts.map(one);
    if (found.every((v) => v === undefined)) return match;
    return found.find((v) => v !== undefined && v !== "") ?? "";
  });
}

const DELETED_COLUMN = "a deleted column";
const DELETED_GROUP = "a deleted group";
const DELETED_LABEL = "a deleted label";
const FORMER_MEMBER = "a former member";
const DELETED_BOARD = "a deleted board";
const DELETED_FORM = "a deleted form";
/** Columns that hold no value of their own, so nothing carries over from them. */
const NO_VALUE = new Set(["item_id", "progress", "rollup", "formula", "created", "last_updated"]);

const list = (parts: string[]) => (parts.length <= 1 ? (parts[0] ?? "") : `${parts.slice(0, -1).join(", ")} and ${parts.at(-1)}`);
const plural = (n: number, word: string) => `${n} ${word}${n === 1 ? "" : "s"}`;
const quote = (s: string) => `“${s}”`;

interface Labelled { id: string; name: string }
const labelsOf = (col: BoardColumnShape): Labelled[] => {
  const raw = col.type === "dropdown" ? col.settings.options : col.settings.labels;
  return Array.isArray(raw) ? (raw as Labelled[]) : [];
};
const columnIn = (board: BoardShape, id: string, scope: "item" | "subitem" = "item") => board.columns.find((c) => c.id === id && c.scope === scope);
const memberName = (board: BoardShape, id: string) => board.members.find((m) => m.userId === id)?.name;
const columnTitle = (board: BoardShape, id: string) => columnIn(board, id)?.title ?? DELETED_COLUMN;
const groupName = (board: BoardShape, id: string) => board.groups.find((g) => g.id === id)?.name ?? DELETED_GROUP;
const formTitle = (board: BoardShape, id: string) => board.forms?.find((f) => f.id === id)?.title;
const otherBoard = (board: BoardShape, id: string) => board.boards?.find((b) => b.id === id);
const boardName = (board: BoardShape, id: string) => otherBoard(board, id)?.name ?? (board.boards ? DELETED_BOARD : "another board");
/** True when an action names a board other than this one. */
const elsewhere = (board: BoardShape, boardId: string | undefined): boardId is string => boardId !== undefined && boardId !== board.id;
/** "New on Sales Pipeline": a group on another board. */
function placeOn(board: BoardShape, boardId: string, groupId: string): string {
  const target = otherBoard(board, boardId);
  const group = target ? (target.groups.find((g) => g.id === groupId)?.name ?? DELETED_GROUP) : board.boards ? DELETED_GROUP : "a group";
  return `${group} on ${boardName(board, boardId)}`;
}

/** A value in a column's own format (Status label id, People ids, `{ date }`…) as words. */
export function describeValue(col: BoardColumnShape, value: unknown, board: BoardShape): string {
  if (value === TODAY) return "today";
  switch (col.type) {
    case "status":
    case "priority":
      return labelsOf(col).find((l) => l.id === value)?.name ?? DELETED_LABEL;
    case "dropdown":
      return Array.isArray(value) ? list(value.map((id) => labelsOf(col).find((l) => l.id === id)?.name ?? DELETED_LABEL)) : DELETED_LABEL;
    case "people":
      return list((Array.isArray(value) ? value : [value]).map((id) => memberName(board, String(id)) ?? FORMER_MEMBER));
    case "checkbox":
      return value === true ? "checked" : "unchecked";
    case "date":
      return typeof value === "object" && value !== null ? String((value as { date?: unknown }).date ?? "") : String(value);
    case "timeline": {
      const v = (value ?? {}) as { from?: unknown; to?: unknown };
      return `${String(v.from ?? "?")} to ${String(v.to ?? "?")}`;
    }
    case "link":
      return typeof value === "object" && value !== null ? String((value as { url?: unknown }).url ?? "") : String(value);
    case "location":
      return typeof value === "object" && value !== null ? String((value as { address?: unknown }).address ?? "") : String(value);
    case "doc":
      return Array.isArray(value) ? plural(value.length, "doc") : "";
    case "goal":
      // Rules only check whether a Goal cell is empty; its progress is read with goals.progress.
      return "a goal";
    case "tags":
      return Array.isArray(value) ? list(value.map(String)) : String(value);
    case "numbers":
    case "rating":
      return String(value);
    default:
      return quote(String(value));
  }
}

/** A value as plain text for emails and comments: like describeValue, but text is not quoted and empty is "". */
export function displayValue(col: BoardColumnShape, value: unknown, board: BoardShape): string {
  if (value === undefined || value === null || value === "" || (Array.isArray(value) && value.length === 0)) return "";
  switch (col.type) {
    case "text":
    case "long_text":
    case "email":
    case "phone":
      return String(value);
    case "files":
      return Array.isArray(value) ? plural(value.length, "file") : "";
    case "doc":
      return Array.isArray(value) ? plural(value.length, "doc") : "";
    default:
      return describeValue(col, value, board);
  }
}

export interface CarryPair { from: BoardColumnShape; to: BoardColumnShape | null }

const sameTitle = (a: string, b: string) => a.trim().toLowerCase() === b.trim().toLowerCase();

/**
 * Where each column's values go on another board: the first column there with the same scope, the same title (ignoring
 * case) and the same type, each used once. Item ID and Progress columns hold no values and are left out.
 */
export function carryPlan(from: BoardColumnShape[], to: BoardColumnShape[]): CarryPair[] {
  const used = new Set<string>();
  return from.filter((c) => !NO_VALUE.has(c.type)).map((c) => {
    const match = to.find((t) => !used.has(t.id) && t.scope === c.scope && t.type === c.type && sameTitle(t.title, c.title)) ?? null;
    if (match) used.add(match.id);
    return { from: c, to: match };
  });
}

/** The target column's label (Status, Priority) or option (Dropdown) with the same name as `id` in the source column. */
export function matchLabel(from: BoardColumnShape, to: BoardColumnShape, id: string): string | undefined {
  const name = labelsOf(from).find((l) => l.id === id)?.name;
  if (name === undefined) return undefined;
  return labelsOf(to).find((l) => sameTitle(l.name, name))?.id;
}

export function describeSchedule(t: ScheduleTrigger): string {
  if (t.every === "hours") return !t.hours || t.hours === 1 ? "Every hour" : `Every ${t.hours} hours`;
  const time = t.time ?? "09:00";
  if (t.every === "day") return `Every day at ${time}`;
  const days = [...(t.days ?? [])].sort((a, b) => a - b).map((d) => WEEKDAYS[d - 1] ?? "?");
  return `Every ${days.length === 7 ? "day" : days.length ? list(days) : "week"} at ${time}`;
}

export function describeTrigger(t: Trigger, board: BoardShape): string {
  switch (t.type) {
    case "item_created": {
      if (!t.formId) return "When an item is created";
      const title = formTitle(board, t.formId);
      if (title) return `When the ${title} form is submitted`;
      return board.forms ? `When ${DELETED_FORM} is submitted` : "When a form is submitted";
    }
    case "column_changed": {
      const col = columnIn(board, t.columnId);
      if (!col) return `When ${DELETED_COLUMN} changes`;
      return t.to === undefined ? `When ${col.title} changes` : `When ${col.title} changes to ${describeValue(col, t.to, board)}`;
    }
    case "moved_to_group":
      return `When an item moves to ${groupName(board, t.groupId)}`;
    case "subitems_done":
      return "When all subitems are done";
    case "comment_added":
      return "When a comment is added";
    case "date_arrives": {
      const title = columnTitle(board, t.columnId);
      if (t.offsetDays === 0) return `When ${title} arrives at ${t.time}`;
      const days = plural(Math.abs(t.offsetDays), "day");
      return `When it's ${days} ${t.offsetDays < 0 ? "before" : "after"} ${title}, at ${t.time}`;
    }
    case "moved_to_board":
      return t.fromBoardId ? `When an item is moved to this board from ${boardName(board, t.fromBoardId)}` : "When an item is moved to this board";
    case "email_from_unknown": {
      const base = "When an email arrives from someone not on this board";
      if (!t.lookup) return base;
      const source = board.lookupSources?.find((s) => s.id === t.lookup!.sourceId);
      return `${base}, looked up in ${source?.name ?? (board.lookupSources ? "a removed lookup" : "a lookup")}`;
    }
    case "email_received":
      return "When a reply arrives on an item";
    case "schedule":
      return describeSchedule(t);
  }
}

const OP_TEXT: Record<ConditionOp, string> = {
  is: "is", is_not: "is not", is_empty: "is empty", is_not_empty: "is not empty", contains: "contains", before: "is before", after: "is after",
};

export function describeCondition(c: Condition, board: BoardShape): string {
  if (isFieldCondition(c) && c.field === REPLY_LABEL_FIELD) {
    const value = String(c.value ?? "");
    const name = value === ENGAGED ? ENGAGED_NAME : (REPLY_LABEL_NAMES[value as ReplyLabel] ?? quote(value));
    return c.op === "is_not" ? `AI does not read it as ${name}` : `AI reads it as ${name}`;
  }
  if (isFieldCondition(c)) {
    const name = c.field.replace(/^lookup\./, "");
    const subject = `the lookup's ${name}`;
    if (c.op === "is_empty" || c.op === "is_not_empty") return `${subject} ${OP_TEXT[c.op]}`;
    const value = name === "interest" && typeof c.value === "string" && c.value in INTEREST_LABELS ? INTEREST_LABELS[c.value as Interest] : String(c.value ?? "");
    return `${subject} ${OP_TEXT[c.op]} ${quote(value)}`;
  }
  const col = columnIn(board, c.columnId);
  const title = col?.title ?? DELETED_COLUMN;
  if (c.op === "is_empty" || c.op === "is_not_empty") return `${title} ${OP_TEXT[c.op]}`;
  return `${title} ${OP_TEXT[c.op]} ${col ? describeValue(col, c.value, board) : String(c.value)}`;
}

/** zod 4's z.email() pattern, copied so this file keeps no imports (the tests check the two agree). */
const EMAIL = /^(?:[A-Za-z0-9_'+\-]+\.)*[A-Za-z0-9_'+\-]*[A-Za-z0-9_+-]@(?:[A-Za-z0-9][A-Za-z0-9\-]*\.)+[A-Za-z]{2,}$/;
/** Column ids are UUIDs; user ids (Better Auth's) aren't. */
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** A send_email recipient (or an Email cell) that is an email address rather than a user or column id. */
export function isEmailAddress(to: string): boolean {
  return to.includes("@") && EMAIL.test(to);
}

function personText(person: string, board: BoardShape, creator = "the item's creator"): string {
  if (person === CREATOR) return creator;
  const col = columnIn(board, person);
  if (col) return `the people in ${col.title}`;
  return memberName(board, person) ?? FORMER_MEMBER;
}

function hostOf(url: string): string {
  try {
    return new URL(url).host;
  } catch {
    return url;
  }
}

export function describeAction(a: RuleAction, board: BoardShape): string {
  switch (a.type) {
    case "set_column": {
      const col = columnIn(board, a.columnId);
      return col ? `set ${col.title} to ${describeValue(col, a.value, board)}` : `set ${DELETED_COLUMN}`;
    }
    case "move_to_group":
      return `move the item to ${groupName(board, a.groupId)}`;
    case "assign_person":
      return `assign ${personText(a.person, board)} in ${columnTitle(board, a.columnId)}`;
    case "create_item": {
      const where = elsewhere(board, a.boardId) ? placeOn(board, a.boardId, a.groupId) : groupName(board, a.groupId);
      return `create the item ${quote(a.name)} in ${where}${a.copyValues ? " with this item's values" : ""}`;
    }
    case "create_subitem":
      return `add the subitem ${quote(a.name)}`;
    case "post_comment":
      return "post a comment";
    case "notify":
      return `notify ${personText(a.person, board)}`;
    case "webhook":
      return `call a webhook at ${hostOf(a.url)}`;
    case "send_email": {
      if (isEmailAddress(a.to)) return `email ${a.to}`;
      const col = columnIn(board, a.to);
      return col?.type === "email" ? `email the address in ${col.title}` : `email ${personText(a.to, board)}`;
    }
    case "move_to_board":
      return `move the item to ${placeOn(board, a.boardId, a.groupId)}`;
    case "reply_summary":
      return `send the replies summary to ${personText(a.person, board, "the rule's creator")}`;
  }
}

/** "When Status changes to Done, move the item to Done". With conditions: "…, and only if A and B, then X and Y". */
export function describeRule(rule: Pick<RuleShape, "trigger" | "conditions" | "actions">, board: BoardShape): string {
  const trigger = describeTrigger(rule.trigger, board);
  const actions = list(rule.actions.map((a) => describeAction(a, board)));
  if (rule.conditions.length === 0) return `${trigger}, ${actions}`;
  return `${trigger}, and only if ${list(rule.conditions.map((c) => describeCondition(c, board)))}, then ${actions}`;
}

/** What a rule refers to that the board no longer has. The panel shows "Needs fixing" when this is not empty. */
export function ruleProblems(rule: Pick<RuleShape, "trigger" | "conditions" | "actions">, board: BoardShape): string[] {
  const out: string[] = [];
  const column = (where: string, id: string, scope: "item" | "subitem" = "item") => {
    const col = columnIn(board, id, scope);
    if (!col) out.push(`${where}: the column was deleted`);
    return col;
  };
  const value = (where: string, col: BoardColumnShape | undefined, v: unknown) => {
    if (!col || v === undefined || v === null || v === TODAY) return;
    const labels = labelsOf(col);
    if ((col.type === "status" || col.type === "priority") && !labels.some((l) => l.id === v)) out.push(`${where}: the ${col.title} label was deleted`);
    if (col.type === "dropdown" && Array.isArray(v) && v.some((id) => !labels.some((l) => l.id === id))) out.push(`${where}: a ${col.title} option was deleted`);
    if (col.type === "people" && (Array.isArray(v) ? v : [v]).some((id) => !board.members.some((m) => m.userId === id))) out.push(`${where}: a person in ${col.title} left the team`);
  };
  const group = (where: string, id: string) => {
    if (!board.groups.some((g) => g.id === id)) out.push(`${where}: the group was deleted`);
  };
  const person = (where: string, id: string, columnAllowed: boolean) => {
    if (id === CREATOR || (columnAllowed && columnIn(board, id))) return;
    if (!board.members.some((m) => m.userId === id)) out.push(`${where}: the person left the team`);
  };
  /** A group on another board; null when the team's boards aren't known or the board is gone. */
  const otherGroup = (where: string, boardId: string, groupId: string): TeamBoardShape | null => {
    if (!board.boards) return null;
    const target = otherBoard(board, boardId);
    if (!target) {
      out.push(`${where}: the board was deleted`);
      return null;
    }
    if (!target.groups.some((g) => g.id === groupId)) out.push(`${where}: the group was deleted`);
    return target;
  };

  const t = rule.trigger;
  if (t.type === "column_changed") value("Trigger", column("Trigger", t.columnId), t.to);
  if (t.type === "date_arrives") column("Trigger", t.columnId);
  if (t.type === "moved_to_group") group("Trigger", t.groupId);
  if (t.type === "item_created" && t.formId && board.forms && !formTitle(board, t.formId)) out.push("Trigger: the form was deleted");
  if (t.type === "moved_to_board" && t.fromBoardId && board.boards && !otherBoard(board, t.fromBoardId)) out.push("Trigger: the board was deleted");
  if (t.type === "email_from_unknown" && t.lookup && board.lookupSources && !board.lookupSources.some((s) => s.id === t.lookup!.sourceId)) out.push("Trigger: the lookup was removed");
  rule.conditions.forEach((c, i) => {
    if (isFieldCondition(c)) return;
    value(`Condition ${i + 1}`, column(`Condition ${i + 1}`, c.columnId), c.value);
  });
  rule.actions.forEach((a, i) => {
    const where = `Action ${i + 1}`;
    switch (a.type) {
      case "set_column": value(where, column(where, a.columnId), a.value); break;
      case "move_to_group": group(where, a.groupId); break;
      case "assign_person": column(where, a.columnId); person(where, a.person, false); break;
      case "create_item":
        if (elsewhere(board, a.boardId)) {
          const target = otherGroup(where, a.boardId, a.groupId);
          if (target) {
            for (const id of Object.keys(a.values ?? {})) {
              if (!target.columns.some((c) => c.id === id && c.scope === "item")) out.push(`${where}: the column was deleted`);
            }
          }
        } else {
          group(where, a.groupId);
          for (const id of Object.keys(a.values ?? {})) column(where, id);
        }
        break;
      case "create_subitem": for (const id of Object.keys(a.values ?? {})) column(where, id, "subitem"); break;
      case "notify": person(where, a.person, true); break;
      case "send_email":
        if (isEmailAddress(a.to)) break;
        // A People or Email column that is gone: a UUID that is neither a column nor a member.
        if (UUID.test(a.to) && !board.members.some((m) => m.userId === a.to)) column(where, a.to);
        else person(where, a.to, true);
        break;
      case "move_to_board": otherGroup(where, a.boardId, a.groupId); break;
      case "reply_summary": person(where, a.person, false); break;
      default: break;
    }
  });
  return out;
}
