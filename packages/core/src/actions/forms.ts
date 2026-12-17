import { randomBytes, randomUUID } from "node:crypto";
import { and, asc, count, eq, inArray } from "drizzle-orm";
import { z } from "zod";
import { member, user } from "../db/schema/auth.ts";
import { formSubmissions, forms } from "../db/schema/forms.ts";
import { columns, groups } from "../db/schema/work.ts";
import {
  type AfterSubmit, CHOICE_DISPLAYS, cleanQuestion, DEFAULT_AFTER_SUBMIT, DEFAULT_FORM_DESIGN, FORM_ACCENTS, FORM_ACCESS, type FormContent,
  type FormQuestion, formProblems, isChoiceType, isFormColumnType, MAX_QUESTIONS, MAX_REDIRECT_DELAY_SECONDS, NAME_QUESTION,
  NEW_QUESTION_TYPE_KEYS, NEW_QUESTION_TYPES, type NewQuestionType, sameContent, toAfterSubmit, toFormContent, uniqueTitle,
} from "../form-text.ts";
import { liveContent, liveFields } from "../forms/drafts.ts";
import { defineAction } from "../runtime/define.ts";
import { invalid, notFound, TuesdayError } from "../runtime/errors.ts";
import type { ActionContext } from "../runtime/types.ts";
import { ColumnSchema, loadBoard, toColumn } from "./boards.ts";
import { type ColumnRow, createColumn, renameColumn } from "./columns.ts";

const Id = z.uuid();
type Row = typeof forms.$inferSelect;

const Label = z.string().trim().min(1).max(200);
const Param = z.string().trim().regex(/^[a-z][a-z0-9_]{0,29}$/, "Use lower-case letters, digits and _ (start with a letter).");
export const QuestionSchema = z.object({
  columnId: z.string().min(1).max(100),
  label: Label,
  help: z.string().max(500).optional(),
  required: z.boolean().default(false),
  display: z.enum(CHOICE_DISPLAYS).optional(),
  hiddenChoices: z.array(z.string().min(1).max(100)).max(200).optional(),
  syncTitle: z.boolean().optional(),
  hidden: z.literal(true).optional(),
  hiddenValue: z.object({ fromParam: Param, fallback: z.string().trim().max(100).optional() }).optional(),
});
/** Draft questions may be unfinished: an empty label is fine until forms.publish. */
const DraftQuestionSchema = QuestionSchema.extend({ label: z.string().max(200) });

const LegacyMessage = z.object({ type: z.literal("message"), text: z.string().trim().min(1).max(1000) });
const LegacyRedirect = z.object({ type: z.literal("redirect"), url: z.url().max(2000) });
const Delay = z.number().int().min(0).max(MAX_REDIRECT_DELAY_SECONDS);
/** { text, redirectUrl?, redirectDelaySeconds? }; the old { type: "message" } and { type: "redirect" } shapes still work. */
export const AfterSubmitSchema = z.union([
  z.object({ text: z.string().trim().min(1).max(1000), redirectUrl: z.url().max(2000).optional(), redirectDelaySeconds: Delay.optional() }),
  LegacyMessage,
  LegacyRedirect,
]).transform(toAfterSubmit);
const DraftAfterSubmitSchema = z.union([
  z.object({ text: z.string().max(1000), redirectUrl: z.string().max(2000).optional(), redirectDelaySeconds: Delay.optional() }),
  LegacyMessage,
  LegacyRedirect,
]).transform(toAfterSubmit);
export const DesignSchema = z.object({ accent: z.enum(FORM_ACCENTS), band: z.boolean() });
const Title = z.string().trim().min(1).max(200);
const Intro = z.string().max(10_000);
const Questions = z.array(QuestionSchema).min(1).max(MAX_QUESTIONS);

const QuestionOut = z.object({
  columnId: z.string(), label: z.string(), help: z.string().optional(), required: z.boolean(),
  display: z.enum(CHOICE_DISPLAYS).optional(), hiddenChoices: z.array(z.string()).optional(), syncTitle: z.boolean().optional(),
  hidden: z.literal(true).optional(), hiddenValue: z.object({ fromParam: z.string(), fallback: z.string().optional() }).optional(),
});
const AfterSubmitOut = z.object({ text: z.string(), redirectUrl: z.string().optional(), redirectDelaySeconds: z.number().optional() });
const ContentSchema = z.object({
  title: z.string(), intro: z.string(), questions: z.array(QuestionOut), design: DesignSchema, groupId: z.string().nullable(),
  afterSubmit: AfterSubmitOut, access: z.enum(FORM_ACCESS),
});

/** The live form's fields, plus the draft the builder edits. */
export const FormSchema = z.object({
  id: z.string(), boardId: z.string(), token: z.string(), title: z.string(), intro: z.string(), questions: z.array(QuestionOut),
  groupId: z.string().nullable(), afterSubmit: AfterSubmitOut, access: z.enum(FORM_ACCESS), enabled: z.boolean(), design: DesignSchema,
  draft: ContentSchema, hasUnpublishedChanges: z.boolean(), publishedAt: z.string().nullable(),
  createdBy: z.string(), createdByName: z.string().nullable(), canEdit: z.boolean(), submissions: z.number().int(),
  problems: z.array(z.string()), createdAt: z.string(), updatedAt: z.string(),
});
export type Form = z.infer<typeof FormSchema>;

/** 24 random bytes as base64url: 32 characters, the public link /f/<token>. */
export const newFormToken = () => randomBytes(24).toString("base64url");

export async function loadForm(ctx: ActionContext, formId: string): Promise<Row> {
  const [row] = await ctx.tx.select().from(forms).where(and(ctx.own(forms), eq(forms.id, formId)));
  if (!row) throw notFound("Form");
  await loadBoard(ctx, row.boardId);
  return row;
}

const canEditForm = (ctx: ActionContext, row: Pick<Row, "createdBy">) => ctx.actor.role === "admin" || row.createdBy === ctx.actor.userId;

export function assertCanEdit(ctx: ActionContext, row: Pick<Row, "createdBy">): void {
  if (!canEditForm(ctx, row)) throw new TuesdayError("forbidden", "Only the person who made this form, or an admin, can change it");
}

const isHttpsUrl = (s: string) => {
  try {
    return new URL(s).protocol === "https:";
  } catch {
    return false;
  }
};
const choiceIds = (settings: Record<string, unknown>, type: string): string[] => {
  const raw = type === "dropdown" ? settings.options : settings.labels;
  return Array.isArray(raw) ? raw.map((c) => String((c as { id?: unknown }).id)) : [];
};

interface Checked { title?: string; questions?: FormQuestion[]; groupId?: string | null; afterSubmit?: AfterSubmit }

/**
 * Checks a form against its board: the title, every question (the name first and required, columns that exist and
 * forms may ask for, once each, labels, buttons only on choice columns, at least one visible choice), the group and the
 * after-submit message and https redirect. A part left out isn't checked. Throws invalid with details.fields keyed by
 * path (questions.2.columnId, groupId, afterSubmit.redirectUrl).
 */
async function validateForm(ctx: ActionContext, boardId: string, f: Checked, verb: "saved" | "published" = "saved") {
  const cols = await ctx.tx.select().from(columns).where(and(ctx.own(columns), eq(columns.boardId, boardId), eq(columns.scope, "item")));
  const fields: Record<string, string> = {};
  const fail = (path: string, message: string) => {
    fields[path] ??= message;
  };
  if (f.title !== undefined && !f.title.trim()) fail("title", "Give the form a title.");
  const questions = f.questions ?? [];
  const [first] = questions;
  if (f.questions && first?.columnId !== NAME_QUESTION) fail("questions.0.columnId", 'The first question is always the item name: { "columnId": "name" }.');
  else if (first && !first.required) fail("questions.0.required", "The name question is always required.");
  const seen = new Set<string>();
  questions.forEach((q, i) => {
    const path = `questions.${i}.columnId`;
    if (seen.has(q.columnId)) return fail(path, "This column is already a question on the form.");
    seen.add(q.columnId);
    if (!q.label.trim()) fail(`questions.${i}.label`, "Each question needs a label.");
    if (q.columnId === NAME_QUESTION) {
      if (i > 0) fail(path, "The name question comes first.");
      return;
    }
    const col = cols.find((c) => c.id === q.columnId);
    if (!col) return fail(path, `No column ${q.columnId} on this board. Call boards.get for column ids.`);
    if (col.type === "people") return fail(path, "People columns can't be on a form: they would show the team's members to anyone with the link.");
    if (!isFormColumnType(col.type)) return fail(path, `${col.title} is a ${col.type} column, which forms can't ask for.`);
    if (q.hidden) {
      if (col.type !== "text") fail(`questions.${i}.hidden`, "Only Text questions can be hidden.");
      if (!q.hiddenValue) fail(`questions.${i}.hiddenValue`, "A hidden question needs the URL parameter it reads.");
      if (q.required) fail(`questions.${i}.required`, "A hidden question can't be required.");
    }
    if (q.display === "buttons" && !isChoiceType(col.type)) fail(`questions.${i}.display`, "Only Status, Priority and Dropdown questions can show buttons.");
    if (isChoiceType(col.type) && q.hiddenChoices?.length) {
      const ids = choiceIds(col.settings, col.type);
      if (ids.length > 0 && ids.every((id) => q.hiddenChoices!.includes(id))) fail(`questions.${i}.hiddenChoices`, "Show at least one choice.");
    }
  });
  if (f.groupId) {
    const [group] = await ctx.tx.select({ id: groups.id }).from(groups).where(and(ctx.own(groups), eq(groups.id, f.groupId), eq(groups.boardId, boardId)));
    if (!group) fail("groupId", `No group ${f.groupId} on this board. Call boards.get for group ids.`);
  }
  if (f.afterSubmit) {
    if (!f.afterSubmit.text.trim()) fail("afterSubmit.text", "Write the message people see after they submit.");
    if (f.afterSubmit.redirectUrl !== undefined && !isHttpsUrl(f.afterSubmit.redirectUrl)) fail("afterSubmit.redirectUrl", "Redirects must use https://");
  }
  const problems = Object.entries(fields);
  if (problems.length) throw invalid(`This form can't be ${verb}. ${problems.map(([p, m]) => `${p}: ${m}`).join(" ")}`, { fields });
}

/** Questions with syncTitle on rename their column to the label (column titles aren't drafted: the rename is immediate). */
async function renameSyncedColumns(ctx: ActionContext, boardId: string, questions: FormQuestion[]) {
  const synced = questions.filter((q) => q.syncTitle && q.columnId !== NAME_QUESTION && q.label.trim() !== "");
  if (synced.length === 0) return;
  const cols = await ctx.tx.select().from(columns).where(and(ctx.own(columns), eq(columns.boardId, boardId), eq(columns.scope, "item")));
  for (const q of synced) {
    const col = cols.find((c) => c.id === q.columnId);
    const title = q.label.trim().slice(0, 100);
    if (col && col.title !== title) await renameColumn(ctx, col, title);
  }
}

const choice = (name: string, color: string) => ({ id: randomUUID(), name, color });
/** A new question's column settings: Single and Multiple choice start with two choices. */
function newColumnSettings(type: NewQuestionType): Record<string, unknown> | undefined {
  if (type === "single_choice") return { labels: [choice("Option 1", "blue"), choice("Option 2", "green")] };
  if (type === "multiple_choice") return { options: [choice("Option 1", "blue"), choice("Option 2", "green")], multiple: true };
  return undefined;
}

/** Forms as the builder and agents see them: live fields, the draft, the creator's name, the submission count and what needs fixing. */
export async function presentForms(ctx: ActionContext, rows: Row[]): Promise<Form[]> {
  if (rows.length === 0) return [];
  const ids = rows.map((r) => r.id);
  const creators = [...new Set(rows.map((r) => r.createdBy))];
  const counts = await ctx.tx.select({ formId: formSubmissions.formId, n: count() }).from(formSubmissions)
    .where(and(ctx.own(formSubmissions), inArray(formSubmissions.formId, ids), eq(formSubmissions.accepted, true)))
    .groupBy(formSubmissions.formId);
  const cols = await ctx.tx.select().from(columns).where(and(ctx.own(columns), inArray(columns.boardId, [...new Set(rows.map((r) => r.boardId))])));
  // user and member are Better Auth's tables: no account_id. tuesday_app may read user id, name and email.
  const names = await ctx.tx.select({ id: user.id, name: user.name }).from(user).where(inArray(user.id, creators));
  const stillHere = await ctx.tx.select({ userId: member.userId }).from(member)
    .where(and(eq(member.organizationId, ctx.accountId), inArray(member.userId, creators)));
  const countOf = new Map(counts.map((c) => [c.formId, c.n]));
  const nameOf = new Map(names.map((n) => [n.id, n.name]));
  const members = new Set(stillHere.map((m) => m.userId));
  return rows.map((row) => {
    const live = liveContent(row);
    const draft = toFormContent(row.draft);
    return {
      id: row.id, boardId: row.boardId, token: row.token, title: live.title, intro: live.intro, questions: live.questions,
      groupId: live.groupId, afterSubmit: live.afterSubmit, access: live.access, enabled: row.enabled, design: live.design,
      draft, hasUnpublishedChanges: row.publishedAt === null || !sameContent(draft, live), publishedAt: row.publishedAt?.toISOString() ?? null,
      createdBy: row.createdBy, createdByName: nameOf.get(row.createdBy) ?? null, canEdit: canEditForm(ctx, row),
      submissions: countOf.get(row.id) ?? 0,
      problems: formProblems(row.questions, cols.filter((c) => c.boardId === row.boardId), members.has(row.createdBy)),
      createdAt: row.createdAt.toISOString(), updatedAt: row.updatedAt.toISOString(),
    };
  });
}

const one = async (ctx: ActionContext, row: Row) => (await presentForms(ctx, [row]))[0]!;

export const formsList = defineAction({
  name: "forms.list",
  description: "List a board's forms, oldest first, each with its live fields, its draft (what the builder edits; hasUnpublishedChanges when it differs), public link token (/f/<token>), on/off state, publishedAt, submission count and a problems list (deleted columns, a creator who left).",
  input: z.object({ boardId: Id }),
  output: z.object({ forms: z.array(FormSchema) }),
  kind: "read",
  role: "member",
  async run(ctx, input) {
    await loadBoard(ctx, input.boardId);
    const rows = await ctx.tx.select().from(forms).where(and(ctx.own(forms), eq(forms.boardId, input.boardId))).orderBy(asc(forms.createdAt));
    return { forms: await presentForms(ctx, rows) };
  },
});

export const formsGet = defineAction({
  name: "forms.get",
  description: "Get one form with its live fields, its draft, link token, submission count and problems.",
  input: z.object({ formId: Id }),
  output: FormSchema,
  kind: "read",
  role: "member",
  async run(ctx, input) {
    return one(ctx, await loadForm(ctx, input.formId));
  },
});

export const formsCreate = defineAction({
  name: "forms.create",
  description:
    "Create an intake form on a board. Each submission creates an item on the board (made as you, via form). The form starts as a draft " +
    "that isn't accepting answers: pass publish: true to make it live at once (it is checked as forms.publish does, and nothing is saved " +
    "if it can't publish), or call forms.publish later. title defaults to the board's name; questions default to the name " +
    "question only. questions are in order and the first is always { columnId: \"name\", label, required: true }, the item's name. The others " +
    "use column ids from boards.get (or add them later with forms.addQuestion); forms can ask for text, long_text, email, phone, link, " +
    "numbers, rating, date, status, priority, dropdown, tags, checkbox and files columns, never people. Status, priority and dropdown questions " +
    "can have display \"buttons\" and hiddenChoices (label or option ids). groupId is where new items go (the board's first group when null). " +
    "afterSubmit is { text, redirectUrl?, redirectDelaySeconds? } (https). access is public (anyone with the link) or team (signed-in members). " +
    "design is { accent: one of the label colours, band }. The link is /f/<token>. Wrong ids return invalid with details.fields.",
  input: z.object({
    boardId: Id, title: Title.optional(), intro: Intro.default(""), questions: Questions.optional(), groupId: Id.nullable().default(null),
    afterSubmit: AfterSubmitSchema.default(DEFAULT_AFTER_SUBMIT), access: z.enum(FORM_ACCESS).default("public"), design: DesignSchema.default(DEFAULT_FORM_DESIGN),
    publish: z.boolean().default(false),
  }),
  output: FormSchema,
  kind: "write",
  role: "member",
  async run(ctx, input) {
    const board = await loadBoard(ctx, input.boardId);
    const content: FormContent = {
      title: input.title ?? board.name.slice(0, 200), intro: input.intro,
      questions: (input.questions ?? [{ columnId: NAME_QUESTION, label: "Name", required: true }]).map(cleanQuestion),
      design: input.design, groupId: input.groupId, afterSubmit: input.afterSubmit, access: input.access,
    };
    await validateForm(ctx, board.id, content);
    const [row] = await ctx.tx.insert(forms).values({
      accountId: ctx.accountId, boardId: board.id, token: newFormToken(), ...liveFields(content), draft: content, enabled: false, createdBy: ctx.actor.userId,
    }).returning();
    await ctx.log({ action: "forms.create", targetType: "form", targetId: row!.id, after: { title: row!.title, access: row!.access } });
    return one(ctx, input.publish ? await publishRow(ctx, row!) : row!);
  },
});

export const formsUpdate = defineAction({
  name: "forms.update",
  description:
    "Change a form. Changes are saved as a draft: pass publish: true to make them live in the same call (checked as forms.publish does; " +
    "nothing is saved if it can't publish), or call forms.publish later. Any of title, intro, questions, groupId, afterSubmit, " +
    "access and design (same shapes as forms.create; the draft may be unfinished, forms.publish checks it). enabled applies at once: false " +
    "closes the form (\"This form isn't accepting answers\"), true opens a form that has been published. Only the form's creator or an admin can change it.",
  input: z.object({
    formId: Id, title: z.string().max(200).optional(), intro: Intro.optional(), questions: z.array(DraftQuestionSchema).min(1).max(MAX_QUESTIONS).optional(),
    groupId: Id.nullable().optional(), afterSubmit: DraftAfterSubmitSchema.optional(), access: z.enum(FORM_ACCESS).optional(),
    design: DesignSchema.optional(), enabled: z.boolean().optional(), publish: z.boolean().default(false),
  }),
  output: FormSchema,
  kind: "write",
  role: "member",
  async run(ctx, input) {
    const row = await loadForm(ctx, input.formId);
    assertCanEdit(ctx, row);
    if (input.enabled === true && row.publishedAt === null) {
      throw invalid("Publish the form before it accepts answers: call forms.publish.", {
        fields: { enabled: "Publish the form first. Its first publish starts accepting answers." },
      });
    }
    const before = toFormContent(row.draft);
    const draft: FormContent = {
      title: input.title ?? before.title, intro: input.intro ?? before.intro,
      questions: input.questions ? input.questions.map(cleanQuestion) : before.questions,
      design: input.design ?? before.design, groupId: input.groupId === undefined ? before.groupId : input.groupId,
      afterSubmit: input.afterSubmit ?? before.afterSubmit, access: input.access ?? before.access,
    };
    const enabled = input.enabled ?? row.enabled;
    const [updated] = await ctx.tx.update(forms).set({ draft, enabled, updatedAt: new Date() })
      .where(and(ctx.own(forms), eq(forms.id, row.id))).returning();
    await ctx.log({
      action: "forms.update", targetType: "form", targetId: row.id,
      before: { title: before.title, enabled: row.enabled, questions: before.questions },
      after: { title: draft.title, enabled, questions: draft.questions },
    });
    if (input.questions) await renameSyncedColumns(ctx, row.boardId, draft.questions);
    // A rename can rewrite synced labels in this draft too: read the form again.
    const saved = input.questions ? await loadForm(ctx, row.id) : updated!;
    return one(ctx, input.publish ? await publishRow(ctx, saved) : saved);
  },
});

export const formsPublish = defineAction({
  name: "forms.publish",
  description:
    "Publish a form: check its draft (a title, labels, columns that exist on the board and forms may ask for, the group, the after-submit " +
    "message and an https redirect) and make it the live form the public link and automations use. The first publish also starts accepting " +
    "answers. Problems return invalid with details.fields keyed by path (questions.2.columnId, groupId, afterSubmit.redirectUrl). Only the " +
    "form's creator or an admin can do this.",
  input: z.object({ formId: Id }),
  output: FormSchema,
  kind: "write",
  role: "member",
  async run(ctx, input) {
    const row = await loadForm(ctx, input.formId);
    assertCanEdit(ctx, row);
    return one(ctx, await publishRow(ctx, row));
  },
});

/** Checks a form's draft and copies it live, in the caller's transaction. The first publish starts accepting answers. */
async function publishRow(ctx: ActionContext, row: Row): Promise<Row> {
  const draft = toFormContent(row.draft);
  await validateForm(ctx, row.boardId, draft, "published");
  const now = new Date();
  const [updated] = await ctx.tx.update(forms)
    .set({ ...liveFields(draft), publishedAt: now, enabled: row.publishedAt === null ? true : row.enabled, updatedAt: now })
    .where(and(ctx.own(forms), eq(forms.id, row.id))).returning();
  await ctx.log({
    action: "forms.publish", targetType: "form", targetId: row.id,
    before: { title: row.title, questions: row.questions, enabled: row.enabled },
    after: { title: updated!.title, questions: updated!.questions, enabled: updated!.enabled },
  });
  return updated!;
}

export const formsAddQuestion = defineAction({
  name: "forms.addQuestion",
  description:
    "Add a question to a form's draft (call forms.publish to make it live). Pass type for a new question, which also creates its column on " +
    `the form's board (${NEW_QUESTION_TYPES.map((t) => `${t.type} makes a ${t.column} column`).join(", ")}; single_choice and ` +
    "multiple_choice start with the choices Option 1 and Option 2), or columnId for an existing column of the board. label defaults to the " +
    "column title; a new column is titled after the label or the type, made unique (\"Short text 2\"). When the column's title is the label, its question starts with syncTitle " +
    "on, so relabelling the question renames the column (set syncTitle false with forms.update to stop that); a label that had to be made " +
    "unique keeps syncTitle off. position is the question's index " +
    "(1 is right after the name question; the end when left out). Only the form's creator or an admin can do this.",
  input: z.object({
    formId: Id, type: z.enum(NEW_QUESTION_TYPE_KEYS).optional(), columnId: Id.optional(), label: Label.optional(),
    position: z.number().int().min(1).max(MAX_QUESTIONS).optional(),
  }).refine((i) => (i.type === undefined) !== (i.columnId === undefined), { message: "Pass type (a new question) or columnId (a board column)" }),
  output: z.object({ form: FormSchema, column: ColumnSchema }),
  kind: "write",
  role: "member",
  async run(ctx, input) {
    const row = await loadForm(ctx, input.formId);
    assertCanEdit(ctx, row);
    const draft = toFormContent(row.draft);
    if (draft.questions.length >= MAX_QUESTIONS) throw invalid(`A form can ask at most ${MAX_QUESTIONS} questions.`);
    const cols = await ctx.tx.select().from(columns).where(and(ctx.own(columns), eq(columns.boardId, row.boardId), eq(columns.scope, "item")));
    let column: ColumnRow;
    // A new column is named after its question, so its title follows the label; an existing column keeps its own.
    let isNew = false;
    if (input.columnId) {
      const found = cols.find((c) => c.id === input.columnId);
      if (!found) throw notFound("Column");
      if (!isFormColumnType(found.type)) throw invalid(`${found.title} is a ${found.type} column, which forms can't ask for.`);
      if (draft.questions.some((q) => q.columnId === found.id)) throw invalid("This column is already a question on the form.");
      column = found;
    } else {
      const def = NEW_QUESTION_TYPES.find((t) => t.type === input.type)!;
      const title = uniqueTitle((input.label ?? def.name).slice(0, 95), cols.map((c) => c.title));
      column = await createColumn(ctx, row.boardId, { scope: "item", type: def.column, title, settings: newColumnSettings(def.type) });
      isNew = true;
    }
    const label = input.label ?? column.title;
    // Sync only when the title is the label: a label made unique ("Email 2") or cut to fit would rename the column back to a duplicate.
    const syncTitle = isNew && column.title === label;
    const question = cleanQuestion({ columnId: column.id, label, required: false, ...(syncTitle ? { syncTitle } : {}) });
    const at = Math.min(input.position ?? draft.questions.length, draft.questions.length);
    const next: FormContent = { ...draft, questions: [...draft.questions.slice(0, at), question, ...draft.questions.slice(at)] };
    const [updated] = await ctx.tx.update(forms).set({ draft: next, updatedAt: new Date() })
      .where(and(ctx.own(forms), eq(forms.id, row.id))).returning();
    await ctx.log({ action: "forms.addQuestion", targetType: "form", targetId: row.id, after: { columnId: column.id, label: question.label, position: at } });
    return { form: await one(ctx, updated!), column: toColumn(column) };
  },
});

export const formsDelete = defineAction({
  name: "forms.delete",
  description: "Delete a form. Its link stops working; the items it already created stay on the board. This can't be undone. Only the form's creator or an admin can do this. Ask the user to confirm first.",
  input: z.object({ formId: Id }),
  output: z.object({ deleted: z.literal(true) }),
  kind: "destructive",
  role: "member",
  async run(ctx, input) {
    const row = await loadForm(ctx, input.formId);
    assertCanEdit(ctx, row);
    await ctx.tx.delete(forms).where(and(ctx.own(forms), eq(forms.id, row.id)));
    await ctx.log({ action: "forms.delete", targetType: "form", targetId: row.id, before: { title: row.title, boardId: row.boardId } });
    return { deleted: true as const };
  },
});

export const formsRegenerateToken = defineAction({
  name: "forms.regenerateToken",
  description: "Give a form a new link. The old link stops working at once. Only the form's creator or an admin can do this.",
  input: z.object({ formId: Id }),
  output: FormSchema,
  kind: "write",
  role: "member",
  async run(ctx, input) {
    const row = await loadForm(ctx, input.formId);
    assertCanEdit(ctx, row);
    const [updated] = await ctx.tx.update(forms).set({ token: newFormToken(), updatedAt: new Date() })
      .where(and(ctx.own(forms), eq(forms.id, row.id))).returning();
    await ctx.log({ action: "forms.regenerateToken", targetType: "form", targetId: row.id });
    return one(ctx, updated!);
  },
});
