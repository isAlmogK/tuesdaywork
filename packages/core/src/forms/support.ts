// Support requests: a signed-in person's message, sent by the server through the owner's support form (submitForm with
// meta.trusted). Pure: the form's questions are found by kind, not by title or position.
import { isChoiceType, MAX_HIDDEN_LENGTH, NAME_QUESTION, type PublicQuestion } from "../form-text.ts";
import type { PublicForm } from "./public.ts";

/** What the server sends. Email, team and plan come from the session, never from the browser. */
export interface SupportRequest { topic: string | null; message: string; page: string | null; email: string; team: string | null; plan: string | null }
/** What the Help dialog needs to know about the support form. */
export interface SupportForm { topics: { id: string; label: string }[]; topicColumnId: string | null; filesColumnId: string | null }

/** The item's name: the first non-empty line of the message, cut at this many characters. */
export const SUPPORT_NAME_LENGTH = 80;
/** The hidden Text questions' URL parameters. */
export const SUPPORT_PARAMS = { team: "team", plan: "plan", page: "page" } as const;

const first = (form: PublicForm, match: (q: PublicQuestion) => boolean) => form.questions.find(match) ?? null;
const messageQuestion = (form: PublicForm) => first(form, (q) => q.type === "long_text");
const topicQuestion = (form: PublicForm) => first(form, (q) => isChoiceType(q.type));

/** The topics and the topic and files questions; null when the form has no message (long text) question. */
export function supportForm(form: PublicForm): SupportForm | null {
  if (!messageQuestion(form)) return null;
  const topic = topicQuestion(form);
  return {
    topics: topic ? topic.options.map((o) => ({ id: o.id, label: o.name })) : [],
    topicColumnId: topic?.columnId ?? null,
    filesColumnId: first(form, (q) => q.type === "files")?.columnId ?? null,
  };
}

const nameOf = (message: string) =>
  (message.split(/\r?\n/).map((l) => l.trim()).find((l) => l !== "") ?? "").slice(0, SUPPORT_NAME_LENGTH);
/** The path alone: no query string or hash, which can hold tokens. */
const pathOf = (page: string) => page.split(/[?#]/)[0]!.trim().slice(0, MAX_HIDDEN_LENGTH);

/** The answers for submitForm, keyed by column id. A question the form lacks, and an empty or unknown value, is left out. */
export function supportAnswers(form: PublicForm, req: SupportRequest): Record<string, unknown> {
  const message = req.message.trim();
  const out: Record<string, unknown> = { [NAME_QUESTION]: nameOf(message) };
  const email = first(form, (q) => q.type === "email");
  if (email && req.email.trim()) out[email.columnId] = req.email.trim();
  const topic = topicQuestion(form);
  if (topic && req.topic && topic.options.some((o) => o.id === req.topic)) {
    out[topic.columnId] = topic.type === "dropdown" ? [req.topic] : req.topic;
  }
  const msg = messageQuestion(form);
  if (msg && message) out[msg.columnId] = message;
  const hidden = (param: string, value: string | null) => {
    const field = form.hidden.find((h) => h.param === param);
    const v = value?.trim().slice(0, MAX_HIDDEN_LENGTH);
    if (field && v) out[field.columnId] = v;
  };
  hidden(SUPPORT_PARAMS.team, req.team);
  hidden(SUPPORT_PARAMS.plan, req.plan);
  hidden(SUPPORT_PARAMS.page, req.page === null ? null : pathOf(req.page));
  return out;
}
