import type { PublicForm } from "@tuesday/core";
import {
  type AfterSubmit, type FormColumnShape, type FormContent, type FormQuestion, formColumns, MAX_QUESTIONS, MAX_REDIRECT_DELAY_SECONDS,
  NAME_QUESTION, NEW_QUESTION_TYPES, type PublicQuestion, toHiddenFields, toPublicQuestions,
} from "@tuesday/core/form-text";
import type { Column, Form } from "@/lib/types";

// The form builder's pure logic. Every edit takes the draft content and returns the next one (or the same object when
// nothing changes); use-form-builder.ts saves it.

export type FormStatus = "draft" | "live" | "paused";
const STATUS_LABEL: Record<FormStatus, string> = { draft: "Draft", live: "Live", paused: "Paused" };

export const columnShapes = (columns: Column[]): FormColumnShape[] =>
  columns.map((c) => ({ id: c.id, title: c.title, type: c.type, scope: c.scope, settings: c.settings }));

/** Draft until the first publish; then Live or Paused by Accepting answers. */
export function formStatus(form: Pick<Form, "publishedAt" | "enabled">): FormStatus {
  if (form.publishedAt === null) return "draft";
  return form.enabled ? "live" : "paused";
}

export interface PublishState { status: FormStatus; changes: boolean; label: string }

/**
 * The form's one state, for its badge: "Draft" (never published), "Live" or "Paused", and "· unpublished changes" when
 * the draft differs from the live form. unsaved: an edit here is still saving (it will differ once saved).
 */
export function publishState(form: Pick<Form, "publishedAt" | "enabled" | "hasUnpublishedChanges">, unsaved: boolean): PublishState {
  const status = formStatus(form);
  const changes = form.hasUnpublishedChanges || unsaved;
  const label = status !== "draft" && changes ? `${STATUS_LABEL[status]} · unpublished changes` : STATUS_LABEL[status];
  return { status, changes, label };
}

/** The first publish makes the form; later ones put the draft's changes live. */
export const publishButtonLabel = (form: Pick<Form, "publishedAt">) => (form.publishedAt === null ? "Publish" : "Publish changes");
export const NOTHING_TO_PUBLISH = "Nothing new to publish";

export const answersLabel = (n: number) => (n === 1 ? "1 answer" : `${n} answers`);

/** Publish is off when the live form matches the draft and no edit is waiting to save. */
export const publishDisabled = (form: Pick<Form, "hasUnpublishedChanges">, unsaved: boolean) => !unsaved && !form.hasUnpublishedChanges;

/** The form the Form tab opens: the one in the link, else the most recently updated. */
export function pickForm(forms: Form[], formId: string | null): Form | null {
  const linked = formId ? forms.find((f) => f.id === formId) : undefined;
  if (linked) return linked;
  return forms.reduce<Form | null>((best, f) => (best === null || f.updatedAt > best.updatedAt ? f : best), null);
}

/** The board's allowed columns that aren't questions yet: the "+" menu's Board columns and the "Not on the form" tray. */
export function askableColumns(d: FormContent, columns: FormColumnShape[]): FormColumnShape[] {
  const asked = new Set(d.questions.map((q) => q.columnId));
  return formColumns(columns).filter((c) => !asked.has(c.id));
}

export const plusMenu = (d: FormContent, columns: FormColumnShape[]) => ({ boardColumns: askableColumns(d, columns), newQuestions: NEW_QUESTION_TYPES });

/** position: the new question's index, kept after the name question; the end when left out. A column already asked is left alone. */
export function insertQuestion(d: FormContent, question: FormQuestion, position: number = d.questions.length): FormContent {
  if (d.questions.length >= MAX_QUESTIONS || d.questions.some((q) => q.columnId === question.columnId)) return d;
  const at = Math.min(Math.max(Math.trunc(position), 1), d.questions.length);
  return { ...d, questions: [...d.questions.slice(0, at), question, ...d.questions.slice(at)] };
}

export const addColumnQuestion = (d: FormContent, column: Pick<FormColumnShape, "id" | "title">, position?: number) =>
  insertQuestion(d, { columnId: column.id, label: column.title, required: false }, position);

export const addAllColumns = (d: FormContent, columns: Pick<FormColumnShape, "id" | "title">[]) =>
  columns.reduce((acc, c) => addColumnQuestion(acc, c), d);

/** The name question (index 0) can't be removed. Removing keeps the column and its data. */
export function removeQuestion(d: FormContent, index: number): FormContent {
  if (index <= 0 || index >= d.questions.length) return d;
  return { ...d, questions: d.questions.filter((_, i) => i !== index) };
}

/** Move up or down (the card menu). The name question doesn't move, and nothing moves above it. */
export function moveQuestion(d: FormContent, index: number, delta: -1 | 1): FormContent {
  const to = index + delta;
  if (index <= 0 || to <= 0 || to >= d.questions.length) return d;
  const questions = [...d.questions];
  [questions[index], questions[to]] = [questions[to]!, questions[index]!];
  return { ...d, questions };
}

/** A drag from one index to another, kept below the name question. */
export function moveQuestionTo(d: FormContent, from: number, to: number): FormContent {
  const target = Math.min(Math.max(to, 1), d.questions.length - 1);
  if (from <= 0 || from >= d.questions.length || target === from) return d;
  const questions = [...d.questions];
  const [moved] = questions.splice(from, 1);
  questions.splice(target, 0, moved!);
  return { ...d, questions };
}

export type QuestionPatch = Partial<Pick<FormQuestion, "label" | "help" | "required" | "display" | "syncTitle" | "hiddenValue">>;

/** The name question takes only a label and help, and stays required. */
export function updateQuestion(d: FormContent, index: number, patch: QuestionPatch): FormContent {
  return {
    ...d,
    questions: d.questions.map((q, i) => {
      if (i !== index) return q;
      if (q.columnId !== NAME_QUESTION) return { ...q, ...patch };
      return { ...q, ...(patch.label !== undefined ? { label: patch.label } : {}), ...(patch.help !== undefined ? { help: patch.help } : {}), required: true };
    }),
  };
}

/** param set: the question is hidden, filled from that URL parameter, and never required. null shows it again. */
export function setHidden(d: FormContent, index: number, param: string | null): FormContent {
  return {
    ...d,
    questions: d.questions.map((q, i) => {
      if (i !== index) return q;
      const { hidden: _h, hiddenValue: _v, ...rest } = q;
      return param !== null ? { ...rest, required: false, hidden: true as const, hiddenValue: { ...q.hiddenValue, fromParam: param } } : rest;
    }),
  };
}

export function setChoiceVisible(d: FormContent, index: number, choiceId: string, visible: boolean): FormContent {
  return {
    ...d,
    questions: d.questions.map((q, i) => {
      if (i !== index) return q;
      const hidden = new Set(q.hiddenChoices ?? []);
      if (visible) hidden.delete(choiceId);
      else hidden.add(choiceId);
      const next: FormQuestion = { ...q };
      delete next.hiddenChoices;
      if (hidden.size > 0) next.hiddenChoices = [...hidden];
      return next;
    }),
  };
}

/** After-submit with only the parts that are set (an empty link or a 0 s delay is left out). */
export function setAfterSubmit(d: FormContent, patch: Partial<AfterSubmit>): FormContent {
  const merged = { ...d.afterSubmit, ...patch };
  const afterSubmit: AfterSubmit = { text: merged.text };
  if (merged.redirectUrl) afterSubmit.redirectUrl = merged.redirectUrl;
  if (merged.redirectDelaySeconds) afterSubmit.redirectDelaySeconds = merged.redirectDelaySeconds;
  return { ...d, afterSubmit };
}

export const delaySeconds = (raw: number) => (Number.isFinite(raw) ? Math.min(Math.max(Math.round(raw), 0), MAX_REDIRECT_DELAY_SECONDS) : 0);

/** The draft's questions as respondents see them; an empty label shows as "Untitled question". */
export function previewQuestions(d: FormContent, columns: FormColumnShape[]): PublicQuestion[] {
  return toPublicQuestions(d.questions.map((q) => ({ ...q, label: q.label.trim() || "Untitled question" })), columns);
}

/** The draft as the public page would show it, for the Design tab and Preview. */
export function previewForm(d: FormContent, columns: FormColumnShape[]): PublicForm {
  return {
    token: "preview", title: d.title.trim() || "Untitled form", intro: d.intro, access: d.access, design: d.design,
    questions: previewQuestions(d, columns), hidden: toHiddenFields(d.questions, columns),
  };
}

/** Columns that a question with syncTitle on renames once saved, so the board shows the new title at once. */
export function syncedTitles(d: FormContent, columns: FormColumnShape[]): { columnId: string; title: string }[] {
  return d.questions.flatMap((q) => {
    if (!q.syncTitle || q.columnId === NAME_QUESTION) return [];
    const title = q.label.trim().slice(0, 100);
    const col = columns.find((c) => c.id === q.columnId);
    return col && title && col.title !== title ? [{ columnId: col.id, title }] : [];
  });
}

export interface PublishProblem { path: string; message: string; tab: "edit" | "settings"; columnId: string | null }
const SETTING_NAMES: Record<string, string> = {
  title: "Title", groupId: "New items go to", "afterSubmit.text": "After submit", "afterSubmit.redirectUrl": "Redirect link", access: "Who can answer",
};

/** forms.publish's details.fields as the Publish popover lists them; each names the question to select or the tab to open. */
export function publishProblems(fields: Record<string, string>, d: FormContent): PublishProblem[] {
  return Object.entries(fields).map(([path, message]) => {
    const match = /^questions\.(\d+)\./.exec(path);
    if (match) {
      const i = Number(match[1]);
      return { path, message: `Question ${i + 1}: ${message}`, tab: "edit" as const, columnId: d.questions[i]?.columnId ?? null };
    }
    const name = SETTING_NAMES[path];
    return { path, message: name ? `${name}: ${message}` : message, tab: path === "title" ? ("edit" as const) : ("settings" as const), columnId: null };
  });
}

// forms.addQuestion starts Single and Multiple choice with these names.
const PLACEHOLDER_CHOICE = /^Option \d+$/;

function placeholderNames(d: FormContent, columns: FormColumnShape[], index: number): string[] {
  const q = d.questions[index];
  const shown = q ? previewQuestions({ ...d, questions: [q] }, columns)[0] : undefined;
  return shown ? shown.options.map((o) => o.name).filter((n) => PLACEHOLDER_CHOICE.test(n.trim())) : [];
}

const placeholderMessage = (names: string[]) => `Rename the placeholder ${names.length === 1 ? "choice" : "choices"} (${names.join(", ")}).`;

/** A warning on one question's card and settings: choices on the form still named Option 1, Option 2… */
export function questionWarning(d: FormContent, columns: FormColumnShape[], index: number): string | null {
  const names = placeholderNames(d, columns, index);
  return names.length > 0 ? placeholderMessage(names) : null;
}

export interface PublishWarning { columnId: string; message: string }

/** What's worth a look before publishing but doesn't stop it: the Publish popover lists these (core's problems do stop it). */
export function publishWarnings(d: FormContent, columns: FormColumnShape[]): PublishWarning[] {
  return d.questions.flatMap((q, i) => {
    const names = placeholderNames(d, columns, i);
    return names.length > 0 ? [{ columnId: q.columnId, message: `Question ${i + 1}: ${placeholderMessage(names)}` }] : [];
  });
}

/**
 * What a click on Publish does. With warnings it first opens the popover, and a click while it's open keeps it open and
 * moves focus to Publish anyway, so publishing past a warning is always that explicit choice. Otherwise it publishes.
 */
export function publishClick(warnings: number, open: boolean): "open" | "confirm" | "publish" {
  if (warnings === 0) return "publish";
  return open ? "confirm" : "open";
}

/** The first publish problem of one question, shown on its card. */
export function questionError(fields: Record<string, string>, index: number): string | null {
  const prefix = `questions.${index}.`;
  return Object.entries(fields).find(([path]) => path.startsWith(prefix))?.[1] ?? null;
}

export const formUrl = (origin: string, token: string) => `${origin.replace(/\/+$/, "")}/f/${token}`;
