import { randomBytes } from "node:crypto";
import { and, asc, desc, eq, inArray, ne, sql } from "drizzle-orm";
import { z } from "zod";
import { type BoardShape, describeRule, MAX_ACTIONS, MAX_CONDITIONS, ruleProblems, type Trigger } from "../automation-text.ts";
import { ConditionSchema, RuleActionSchema, RuleFieldsSchema, TriggerSchema } from "../automations/schema.ts";
import { mailSummary } from "../automations/mail-rule.ts";
import { EMAIL_RECEIVED, replySummary } from "../automations/reply.ts";
import { boardShape } from "../automations/shape.ts";
import { nextScheduleRun } from "../automations/time.ts";
import { validateRule } from "../automations/validate.ts";
import { teamTimeZone } from "../automations/zone.ts";
import { user } from "../db/schema/auth.ts";
import { automationRuns, automations, RUN_STATUSES, SKIP_REASONS } from "../db/schema/automations.ts";
import { mailboxes } from "../db/schema/mail.ts";
import { items } from "../db/schema/work.ts";
import { UNKNOWN_SENDER } from "../mailbox/unknown.ts";
import { defineAction } from "../runtime/define.ts";
import { invalid, notFound, TuesdayError } from "../runtime/errors.ts";
import type { ActionContext } from "../runtime/types.ts";
import { loadBoard } from "./boards.ts";

const Id = z.uuid();
type Row = typeof automations.$inferSelect;

export const AutomationSchema = z.object({
  id: z.string(), boardId: z.string(), name: z.string(), enabled: z.boolean(),
  trigger: TriggerSchema, conditions: z.array(ConditionSchema), actions: z.array(RuleActionSchema),
  sentence: z.string(), problems: z.array(z.string()), disabledReason: z.string().nullable(),
  createdBy: z.string(), createdByName: z.string().nullable(), canEdit: z.boolean(),
  lastRun: z.object({ status: z.enum(["succeeded", "failed"]), at: z.string() }).nullable(),
  nextRunAt: z.string().nullable(), createdAt: z.string(), updatedAt: z.string(),
});
export type Automation = z.infer<typeof AutomationSchema>;

export async function loadAutomation(ctx: ActionContext, automationId: string): Promise<Row> {
  const [row] = await ctx.tx.select().from(automations).where(and(ctx.own(automations), eq(automations.id, automationId)));
  if (!row) throw notFound("Automation");
  await loadBoard(ctx, row.boardId);
  return row;
}

export const canEditRule = (ctx: ActionContext, row: Pick<Row, "createdBy">) => ctx.actor.role === "admin" || row.createdBy === ctx.actor.userId;

export function assertCanEdit(ctx: ActionContext, row: Pick<Row, "createdBy">): void {
  if (!canEditRule(ctx, row)) throw new TuesdayError("forbidden", "Only the person who made this rule, or an admin, can change it");
}

/** next_run_at for schedules and checked_until for date rules, from now. Set on create, on a trigger change and on switching on. */
export function timingFields(trigger: Trigger, now: Date, timeZone: string): { nextRunAt: Date | null; checkedUntil: Date | null } {
  return {
    nextRunAt: trigger.type === "schedule" ? nextScheduleRun(trigger, now, timeZone) : null,
    checkedUntil: trigger.type === "date_arrives" ? now : null,
  };
}

/** Each rule's newest run that wasn't skipped. */
async function lastRuns(ctx: ActionContext, ids: string[]) {
  const out = new Map<string, { status: "succeeded" | "failed"; at: string }>();
  if (ids.length === 0) return out;
  const rows = await ctx.tx.selectDistinctOn([automationRuns.automationId], {
    automationId: automationRuns.automationId, status: automationRuns.status, at: automationRuns.startedAt,
  }).from(automationRuns)
    .where(and(ctx.own(automationRuns), inArray(automationRuns.automationId, ids), ne(automationRuns.status, "skipped")))
    .orderBy(automationRuns.automationId, desc(automationRuns.startedAt));
  for (const r of rows) out.set(r.automationId, { status: r.status === "failed" ? "failed" : "succeeded", at: r.at.toISOString() });
  return out;
}

// user is Better Auth's table: no account_id. tuesday_app may read id, name and email only.
async function creatorNames(ctx: ActionContext, ids: string[]) {
  if (ids.length === 0) return new Map<string, string>();
  const rows = await ctx.tx.select({ id: user.id, name: user.name }).from(user).where(inArray(user.id, ids));
  return new Map(rows.map((r) => [r.id, r.name]));
}

/** A webhook URL can be a bearer secret (Slack-style hooks): people who can't edit the rule see only its origin. */
export function maskWebhookUrl(url: string): string {
  const origin = URL.parse(url)?.origin;
  return `${origin && origin !== "null" ? origin : "https://"}/…`;
}

/** Rule actions with webhook URLs reduced to their origin, for places every member can read (the activity log). */
function maskedActions(actions: Row["actions"]): Row["actions"] {
  return actions.map((a) => (a.type === "webhook" ? { ...a, url: maskWebhookUrl(a.url) } : a));
}

function toAutomation(ctx: ActionContext, row: Row, shape: BoardShape, last: Map<string, { status: "succeeded" | "failed"; at: string }>, names: Map<string, string>): Automation {
  const rule = { trigger: row.trigger, conditions: row.conditions, actions: row.actions };
  const canEdit = canEditRule(ctx, row);
  const actions = canEdit ? row.actions : maskedActions(row.actions);
  return {
    id: row.id, boardId: row.boardId, name: row.name, enabled: row.enabled, ...rule, actions,
    sentence: describeRule(rule, shape), problems: ruleProblems(rule, shape), disabledReason: row.disabledReason,
    createdBy: row.createdBy, createdByName: names.get(row.createdBy) ?? null, canEdit,
    lastRun: last.get(row.id) ?? null, nextRunAt: row.nextRunAt?.toISOString() ?? null,
    createdAt: row.createdAt.toISOString(), updatedAt: row.updatedAt.toISOString(),
  };
}

export async function presentRules(ctx: ActionContext, rows: Row[], boardId: string, shape?: BoardShape): Promise<Automation[]> {
  const board = shape ?? (await boardShape(ctx, boardId));
  const last = await lastRuns(ctx, rows.map((r) => r.id));
  const names = await creatorNames(ctx, [...new Set(rows.map((r) => r.createdBy))]);
  return rows.map((row) => toAutomation(ctx, row, board, last, names));
}

const TeamBoardSchema = z.object({
  id: z.string(), name: z.string(),
  groups: z.array(z.object({ id: z.string(), name: z.string() })),
  columns: z.array(z.object({ id: z.string(), title: z.string(), type: z.string(), scope: z.enum(["item", "subitem"]), settings: z.record(z.string(), z.unknown()) })),
});

export const automationsCreate = defineAction({
  name: "automations.create",
  description:
    "Create an automation rule on a board: one trigger, conditions joined with AND (up to 10) and 1 to 10 actions run in order. " +
    "Call boards.get first: every columnId, groupId and label id must come from that board; people are user ids from members.list " +
    "(assign_person also takes \"creator\", the item's creator). Values use the column's own format (Status is the label id). " +
    "Triggers: item_created {formId?: only items that form made, from forms.list}; column_changed {columnId, to?}; moved_to_group {groupId}; " +
    "subitems_done; comment_added; date_arrives {columnId of a Date column, offsetDays -30..30, time HH:MM}; schedule {every: \"week\" with days " +
    "(1 = Monday … 7 = Sunday) and time, \"day\" with time, or \"hours\" with hours 1..24}; moved_to_board {fromBoardId?}: an item was moved to " +
    "this board. " +
    "Trigger email_from_unknown ({ type, lookup?: { sourceId } }) runs when an email arrives in a mailbox connected to this board from an address " +
    "that is on no item: with lookup, only when that sender lookup (automations.list → lookupSources) knows the sender. It has no item, so its " +
    "conditions are lookup conditions ({ field: \"lookup.interest\" | \"lookup.company\" | \"lookup.<field>\", op: is | is_not | is_empty | " +
    "is_not_empty | contains, value }; interest is one of interested, not_interested, out_of_office, wrong_person, unsubscribed, meeting_booked, " +
    "other) and its actions are create_item (this board), create_subitem (on the item it created), notify and webhook. In those names and in " +
    "text, link, email and phone values use {sender.email}, {sender.name}, {sender.domain}, {email.subject}, {mailbox}, " +
    "{lookup.firstName|lastName|name|company|title|website|phone|linkedin|campaign|interest} or {lookup.<field>}, with a fallback as {a | b}; " +
    "\"today\" fills a Date column and \"creator\" a People column. One Email column must get {sender.email}. " +
    "A reply to the team's mail (kept with no item) is read by the team's AI first: a condition { field: \"reply.label\", op: is | is_not, value: " +
    "hot, interested, question, not_now, referral, needs_look, not_interested, remove_me (asked to be removed), out_of_office, auto_reply, not_relevant or engaged (any of the " +
    "first six) } checks the label (a rule with one does nothing, and records no run, for mail the AI didn't read or a label it doesn't want), " +
    "and {reply.label}, {reply.reason} and {reply.follow_up} (an ISO day, or nothing; it fills a Date column) fill text. " +
    "Trigger email_received ({ type }) runs when a reply arrives on an item of this board, once the AI has read it: an item trigger with all " +
    "item actions, reply.label conditions and the same {reply.*}, {sender.*} and {email.subject} variables (in set_column text and Date values too). " +
    "Condition ops: is, is_not, is_empty, is_not_empty, contains (text, tags, people), before and after (dates; \"today\" allowed). " +
    "Actions: set_column {columnId, value; \"today\" for a Date column}, move_to_group {groupId}, assign_person {columnId, person}, create_item {groupId, name, values?, " +
    "boardId? (another board of the team; groupId and values are then that board's), copyValues? (copy the item's values by column title)}, " +
    "create_subitem {name, values?}, post_comment {body}, notify {person: a user id or a People column id, message}, webhook {url, https only}, " +
    "send_email {to: a user id, a People column id, an Email column id (emails the address in the item's cell) or an email address, " +
    "subject, body (markdown)}, move_to_board {boardId, groupId: another board of the team; values " +
    "carry over by column title and type}. Schedule rules allow only create_item, notify (user ids, after a create_item), webhook, send_email " +
    "(user ids or email addresses) and reply_summary {person: a user id or \"creator\"} (schedules only: an Inbox entry counting the board's " +
    "replies by label since the rule last ran, 24 hours the first time; skipped with no_replies when there are none). " +
    "name, body, message and subject may use {item} and {board}; send_email also {Column title}. Wrong ids return invalid with details.fields.",
  input: RuleFieldsSchema.extend({ boardId: Id, enabled: z.boolean().default(true) }),
  output: AutomationSchema,
  kind: "write",
  role: "member",
  async run(ctx, input) {
    await loadBoard(ctx, input.boardId);
    const rule = { name: input.name, trigger: input.trigger, conditions: input.conditions, actions: input.actions };
    await validateRule(ctx, input.boardId, rule);
    const [row] = await ctx.tx.insert(automations).values({
      accountId: ctx.accountId, boardId: input.boardId, ...rule, enabled: input.enabled,
      webhookSecret: randomBytes(32).toString("base64url"), createdBy: ctx.actor.userId,
      ...timingFields(rule.trigger, new Date(), await teamTimeZone(ctx)),
    }).returning();
    await ctx.log({ action: "automations.create", targetType: "automation", targetId: row!.id, after: { name: row!.name, enabled: row!.enabled } });
    return (await presentRules(ctx, [row!], input.boardId))[0]!;
  },
});

export const automationsGet = defineAction({
  name: "automations.get",
  description: "Get one automation rule with its sentence, problems and last run. webhookSecret (for checking X-Tuesday-Signature) and full webhook URLs are shown to the rule's creator and admins; others see only the URL's origin.",
  input: z.object({ automationId: Id }),
  output: AutomationSchema.extend({ webhookSecret: z.string().nullable() }),
  kind: "read",
  role: "member",
  async run(ctx, input) {
    const row = await loadAutomation(ctx, input.automationId);
    const [rule] = await presentRules(ctx, [row], row.boardId);
    return { ...rule!, webhookSecret: canEditRule(ctx, row) ? row.webhookSecret : null };
  },
});

export const automationsList = defineAction({
  name: "automations.list",
  description: "List a board's automation rules, oldest first, each with its sentence, on/off state, who made it, its last run and a problems list (deleted columns, groups, labels, boards, forms or people). Also returns the team's boards (with groups and columns, for move_to_board and create_item elsewhere), this board's forms and emailEnabled (false: send_email runs fail until SMTP is set up). Webhook URLs show only their origin unless you can edit the rule. lookupSources are the team's sender lookups (for the email_from_unknown trigger) and mailboxConnected says whether a mailbox feeds this board.",
  input: z.object({ boardId: Id }),
  output: z.object({
    automations: z.array(AutomationSchema),
    boards: z.array(TeamBoardSchema),
    forms: z.array(z.object({ id: z.string(), title: z.string() })),
    emailEnabled: z.boolean(),
    lookupSources: z.array(z.object({ id: z.string(), name: z.string(), kind: z.string(), status: z.string() })),
    mailboxConnected: z.boolean(),
  }),
  kind: "read",
  role: "member",
  async run(ctx, input) {
    await loadBoard(ctx, input.boardId);
    const shape = await boardShape(ctx, input.boardId);
    const rows = await ctx.tx.select().from(automations)
      .where(and(ctx.own(automations), eq(automations.boardId, input.boardId))).orderBy(asc(automations.createdAt));
    const [box] = await ctx.tx.select({ id: mailboxes.id }).from(mailboxes)
      .where(and(ctx.own(mailboxes), eq(mailboxes.boardId, input.boardId), eq(mailboxes.status, "active"))).limit(1);
    return {
      automations: await presentRules(ctx, rows, input.boardId, shape), boards: shape.boards ?? [], forms: shape.forms ?? [], emailEnabled: ctx.mail !== undefined,
      lookupSources: shape.lookupSources ?? [], mailboxConnected: box !== undefined,
    };
  },
});

export const automationsUpdate = defineAction({
  name: "automations.update",
  description: "Change an automation rule: any of name, trigger, conditions, actions and enabled (same shapes as automations.create). Only the rule's creator or an admin can change it.",
  input: z.object({
    automationId: Id,
    name: z.string().max(200).optional(),
    trigger: TriggerSchema.optional(),
    conditions: z.array(ConditionSchema).max(MAX_CONDITIONS).optional(),
    actions: z.array(RuleActionSchema).min(1).max(MAX_ACTIONS).optional(),
    enabled: z.boolean().optional(),
  }),
  output: AutomationSchema,
  kind: "write",
  role: "member",
  async run(ctx, input) {
    const row = await loadAutomation(ctx, input.automationId);
    assertCanEdit(ctx, row);
    const next = {
      name: input.name ?? row.name, trigger: input.trigger ?? row.trigger,
      conditions: input.conditions ?? row.conditions, actions: input.actions ?? row.actions,
    };
    await validateRule(ctx, row.boardId, next);
    const enabled = input.enabled ?? row.enabled;
    const turnedOn = enabled && !row.enabled;
    const now = new Date();
    const timing = input.trigger !== undefined || turnedOn ? timingFields(next.trigger, now, await teamTimeZone(ctx)) : {};
    const [updated] = await ctx.tx.update(automations)
      .set({ ...next, enabled, disabledReason: turnedOn ? null : row.disabledReason, ...timing, updatedAt: now })
      .where(and(ctx.own(automations), eq(automations.id, row.id))).returning();
    await ctx.log({
      action: "automations.update", targetType: "automation", targetId: row.id,
      before: { name: row.name, enabled: row.enabled, trigger: row.trigger, conditions: row.conditions, actions: maskedActions(row.actions) },
      after: { name: updated!.name, enabled: updated!.enabled, trigger: updated!.trigger, conditions: updated!.conditions, actions: maskedActions(updated!.actions) },
    });
    return (await presentRules(ctx, [updated!], row.boardId))[0]!;
  },
});

export const automationsSetEnabled = defineAction({
  name: "automations.setEnabled",
  description: "Switch an automation rule on or off. Switching on clears the reason Tuesday switched it off. Only the rule's creator or an admin can do this.",
  input: z.object({ automationId: Id, enabled: z.boolean() }),
  output: AutomationSchema,
  kind: "write",
  role: "member",
  async run(ctx, input) {
    const row = await loadAutomation(ctx, input.automationId);
    assertCanEdit(ctx, row);
    const now = new Date();
    const turnedOn = input.enabled && !row.enabled;
    const changes = input.enabled
      ? { enabled: true, disabledReason: null, ...(turnedOn ? timingFields(row.trigger, now, await teamTimeZone(ctx)) : {}) }
      : { enabled: false };
    const [updated] = await ctx.tx.update(automations).set({ ...changes, updatedAt: now })
      .where(and(ctx.own(automations), eq(automations.id, row.id))).returning();
    await ctx.log({ action: "automations.setEnabled", targetType: "automation", targetId: row.id, before: { enabled: row.enabled }, after: { enabled: input.enabled } });
    return (await presentRules(ctx, [updated!], row.boardId))[0]!;
  },
});

export const automationsDelete = defineAction({
  name: "automations.delete",
  description: "Delete an automation rule and its run history. This can't be undone. Only the rule's creator or an admin can do this. Ask the user to confirm first.",
  input: z.object({ automationId: Id }),
  output: z.object({ deleted: z.literal(true) }),
  kind: "destructive",
  role: "member",
  async run(ctx, input) {
    const row = await loadAutomation(ctx, input.automationId);
    assertCanEdit(ctx, row);
    await ctx.tx.delete(automations).where(and(ctx.own(automations), eq(automations.id, row.id)));
    await ctx.log({ action: "automations.delete", targetType: "automation", targetId: row.id, before: { name: row.name, trigger: row.trigger, actions: maskedActions(row.actions) } });
    return { deleted: true as const };
  },
});

const RunStepSchema = z.object({
  type: z.string(), ok: z.boolean(), error: z.object({ code: z.string(), message: z.string() }).optional(),
  /** send_email: whom this run emailed (a retry leaves out whoever an earlier attempt already emailed). */
  sent: z.object({ userIds: z.array(z.string()), addresses: z.array(z.string()) }).optional(),
});
export const AutomationRunSchema = z.object({
  id: z.string(), itemId: z.string().nullable(), itemName: z.string().nullable(),
  status: z.enum(RUN_STATUSES), reason: z.enum(SKIP_REASONS).nullable(),
  steps: z.array(RunStepSchema), failedStep: z.number().int().nullable(), error: z.string().nullable(),
  depth: z.number().int(), startedAt: z.string(), finishedAt: z.string(),
  /** Email rules: "Email from dana@acme.test: Re: K9 records"; reply rules: "Reply from dana@acme.test: Re: Pricing". Null for other triggers. */
  summary: z.string().nullable(),
  /** Email rules with a lookup: "Instantly: Dana Smith, Acme Kennels, interested". */
  lookup: z.string().nullable(),
});

const RUNS_PAGE = 50;
// Paging key (started_at, id), newest first, with microseconds kept from the database (see inbox.list).
const runCursorAt = sql<string>`to_char(${automationRuns.startedAt} at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.US"Z"')`;
const CURSOR = /^(\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{6}Z)_([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})$/i;

function parseRunCursor(cursor: string) {
  const m = CURSOR.exec(cursor);
  const at = m ? new Date(m[1]!) : null;
  if (!m || !at || Number.isNaN(at.getTime()) || at.toISOString().slice(0, 23) !== m[1]!.slice(0, 23)) throw invalid("cursor must be the nextCursor of a previous page");
  return { at: m[1]!, id: m[2]! };
}

export const automationsRuns = defineAction({
  name: "automations.runs",
  description: "A rule's run history, newest first, 50 per page: time, item, status and, for failures, the step that failed and why. Skipped runs (conditions not met, chain limit, rule off, item deleted, sender already on the board, no replies to sum up) are hidden unless includeSkipped is true. For email and reply rules, summary says which email started the run; lookup says what the sender lookup answered.",
  input: z.object({ automationId: Id, cursor: z.string().optional(), includeSkipped: z.boolean().default(false) }),
  output: z.object({ runs: z.array(AutomationRunSchema), nextCursor: z.string().nullable() }),
  kind: "read",
  role: "member",
  async run(ctx, input) {
    const rule = await loadAutomation(ctx, input.automationId);
    const before = input.cursor ? parseRunCursor(input.cursor) : null;
    const rows = await ctx.tx.select({ run: automationRuns, at: runCursorAt, itemName: items.name })
      .from(automationRuns)
      .leftJoin(items, and(ctx.own(items), eq(items.id, automationRuns.itemId)))
      .where(and(
        ctx.own(automationRuns), eq(automationRuns.automationId, rule.id),
        input.includeSkipped ? undefined : ne(automationRuns.status, "skipped"),
        before ? sql`(${automationRuns.startedAt}, ${automationRuns.id}) < (${before.at}::timestamptz, ${before.id}::uuid)` : undefined,
      ))
      .orderBy(desc(automationRuns.startedAt), desc(automationRuns.id))
      .limit(RUNS_PAGE + 1);
    const page = rows.slice(0, RUNS_PAGE);
    const last = page.at(-1);
    return {
      runs: page.map(({ run, itemName }) => {
        const failed = run.steps.findIndex((s) => !s.ok);
        const mail = run.event.type === UNKNOWN_SENDER ? (run.event.payload as { from?: { address?: string }; subject?: string; lookup?: unknown }) : null;
        const reply = run.event.type === EMAIL_RECEIVED ? (run.event.payload as { from?: { address?: string }; subject?: string }) : null;
        return {
          id: run.id, itemId: run.itemId, itemName: itemName ?? null, status: run.status, reason: run.reason ?? null,
          steps: run.steps, failedStep: failed < 0 ? null : failed, error: run.error, depth: run.depth,
          startedAt: run.startedAt.toISOString(), finishedAt: run.finishedAt.toISOString(),
          summary: mail ? mailSummary(mail.from?.address ?? "someone", mail.subject ?? "")
            : reply ? replySummary(reply.from?.address ?? "someone", reply.subject ?? "") : null,
          lookup: typeof mail?.lookup === "string" ? mail.lookup : null,
        };
      }),
      nextCursor: rows.length > RUNS_PAGE && last ? `${last.at}_${last.run.id}` : null,
    };
  },
});

/** What the activity log calls each rule: its name, or its sentence when it has none. Deleted rules are missing. */
export async function ruleLabels(ctx: ActionContext, ids: string[]): Promise<Map<string, string>> {
  const out = new Map<string, string>();
  if (ids.length === 0) return out;
  const rows = await ctx.tx.select().from(automations).where(and(ctx.own(automations), inArray(automations.id, ids)));
  const shapes = new Map<string, BoardShape>();
  for (const row of rows) {
    if (row.name) {
      out.set(row.id, row.name);
      continue;
    }
    let shape = shapes.get(row.boardId);
    if (!shape) {
      shape = await boardShape(ctx, row.boardId);
      shapes.set(row.boardId, shape);
    }
    out.set(row.id, describeRule(row, shape));
  }
  return out;
}
