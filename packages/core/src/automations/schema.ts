import { z } from "zod";
import { CONDITION_OPS, LOOKUP_FIELD_OPS, MAX_ACTIONS, MAX_CONDITIONS, MAX_EMAIL_LENGTH, type Condition, type RuleAction, type Trigger } from "../automation-text.ts";

const Id = z.uuid();
const Time = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/, "Use a 24-hour time like 09:00");
const Person = z.string().min(1).max(100);
const Values = z.record(z.string(), z.unknown());

export const TriggerSchema = z.discriminatedUnion("type", [
  z.object({ type: z.literal("item_created"), formId: Id.optional() }),
  z.object({ type: z.literal("column_changed"), columnId: Id, to: z.unknown().optional() }),
  z.object({ type: z.literal("moved_to_group"), groupId: Id }),
  z.object({ type: z.literal("subitems_done") }),
  z.object({ type: z.literal("comment_added") }),
  z.object({ type: z.literal("date_arrives"), columnId: Id, offsetDays: z.number().int().min(-30).max(30), time: Time }),
  z.object({
    type: z.literal("schedule"),
    every: z.enum(["week", "day", "hours"]),
    days: z.array(z.number().int().min(1).max(7)).min(1).max(7).optional(),
    time: Time.optional(),
    hours: z.number().int().min(1).max(24).optional(),
  }).superRefine((t, ctx) => {
    if (t.every === "week" && !t.days?.length) ctx.addIssue({ code: "custom", path: ["days"], message: "A weekly schedule needs days (1 = Monday … 7 = Sunday)" });
    if (t.every !== "hours" && !t.time) ctx.addIssue({ code: "custom", path: ["time"], message: "This schedule needs a time like 09:00" });
    if (t.every === "hours" && !t.hours) ctx.addIssue({ code: "custom", path: ["hours"], message: "An hourly schedule needs hours (1 to 24)" });
  }),
  z.object({ type: z.literal("moved_to_board"), fromBoardId: Id.optional() }),
  z.object({ type: z.literal("email_from_unknown"), lookup: z.object({ sourceId: Id }).optional() }),
  z.object({ type: z.literal("email_received") }),
]);

export const ColumnConditionSchema = z.object({ columnId: Id, op: z.enum(CONDITION_OPS), value: z.unknown().optional() });
/** A lookup field: one of the standard names, or a source's own field (letters, digits, spaces, _ . -). Or reply.label. */
export const FieldConditionSchema = z.object({
  field: z.string().regex(/^(lookup\.[\p{L}\p{N} _.-]{1,80}|reply\.label)$/u, "Use lookup.<field>, such as lookup.interest, or reply.label"),
  op: z.enum(LOOKUP_FIELD_OPS),
  value: z.string().max(500).optional(),
});
export const ConditionSchema = z.union([ColumnConditionSchema, FieldConditionSchema]);

export const RuleActionSchema = z.discriminatedUnion("type", [
  z.object({ type: z.literal("set_column"), columnId: Id, value: z.unknown() }),
  z.object({ type: z.literal("move_to_group"), groupId: Id }),
  z.object({ type: z.literal("assign_person"), columnId: Id, person: Person }),
  z.object({ type: z.literal("create_item"), groupId: Id, name: z.string().min(1).max(500), values: Values.optional(), boardId: Id.optional(), copyValues: z.boolean().optional() }),
  z.object({ type: z.literal("create_subitem"), name: z.string().min(1).max(500), values: Values.optional() }),
  z.object({ type: z.literal("post_comment"), body: z.string().min(1).max(20_000) }),
  z.object({ type: z.literal("notify"), person: Person, message: z.string().min(1).max(1000) }),
  z.object({ type: z.literal("webhook"), url: z.url().max(2000) }),
  // to: a user id, a People or Email column id, or an email address.
  z.object({ type: z.literal("send_email"), to: z.string().min(1).max(MAX_EMAIL_LENGTH), subject: z.string().min(1).max(200), body: z.string().min(1).max(10_000) }),
  z.object({ type: z.literal("move_to_board"), boardId: Id, groupId: Id }),
  z.object({ type: z.literal("reply_summary"), person: Person }),
]);

export const RuleFieldsSchema = z.object({
  name: z.string().max(200).default(""),
  trigger: TriggerSchema,
  conditions: z.array(ConditionSchema).max(MAX_CONDITIONS).default([]),
  actions: z.array(RuleActionSchema).min(1).max(MAX_ACTIONS),
});

// Compile-time checks: what zod parses must fit automation-text's types (describeRule and the web app use those).
type Fits<A extends B, B> = A;
export type TriggerFits = Fits<z.output<typeof TriggerSchema>, Trigger>;
export type ConditionFits = Fits<z.output<typeof ConditionSchema>, Condition>;
export type ActionFits = Fits<z.output<typeof RuleActionSchema>, RuleAction>;
