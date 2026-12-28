// Form types, limits and copy shared by core and the web app's Client Components. No imports on purpose, like
// automation-text: the public form page and the form builder import it at runtime through `@tuesday/core/form-text`.

/** The first question of every form: the item's name. */
export const NAME_QUESTION = "name";

export const FORM_COLUMN_TYPES = [
  "text", "long_text", "email", "phone", "link", "numbers", "rating", "date", "status", "priority", "dropdown", "tags", "checkbox", "files",
] as const;
export type FormColumnType = (typeof FORM_COLUMN_TYPES)[number];
/** public: anyone with the link. team: signed-in members of the form's team. */
export const FORM_ACCESS = ["public", "team"] as const;
export type FormAccess = (typeof FORM_ACCESS)[number];

/** The label colours (APPEARANCE_COLORS in appearance.ts; this file can't import it). */
export const FORM_ACCENTS = [
  "blue", "green", "orange", "red", "purple", "pink", "teal", "yellow", "indigo", "lime", "amber", "cyan", "sky", "violet", "rose", "gray",
] as const;
export type FormAccent = (typeof FORM_ACCENTS)[number];
/** accent: the header band, the submit button and focused inputs on the public form. band: a strip in the accent above the title. */
export interface FormDesign { accent: FormAccent; band: boolean }
export const DEFAULT_FORM_DESIGN: FormDesign = { accent: "blue", band: true };

/** How Status, Priority and Dropdown questions offer their choices. */
export const CHOICE_DISPLAYS = ["dropdown", "buttons"] as const;
export type ChoiceDisplay = (typeof CHOICE_DISPLAYS)[number];

export interface FormQuestion {
  columnId: string;
  label: string;
  help?: string;
  required: boolean;
  /** Status, Priority and Dropdown only; a dropdown when absent. */
  display?: ChoiceDisplay;
  /** Label or option ids the form doesn't offer. */
  hiddenChoices?: string[];
  /** On: the label and the column's title stay the same (editing either changes both). */
  syncTitle?: boolean;
  /** Text questions only: never shown; the value comes from the page (a URL parameter or a posted field). */
  hidden?: true;
  hiddenValue?: { fromParam: string; fallback?: string };
}

/** The message after submit, then optionally the https link people go to after redirectDelaySeconds (absent: at once). */
export interface AfterSubmit { text: string; redirectUrl?: string; redirectDelaySeconds?: number }
/** What rows saved before migration 0021 can hold. toAfterSubmit reads them. */
export type LegacyAfterSubmit = { type: "message"; text: string } | { type: "redirect"; url: string };
export const DEFAULT_AFTER_SUBMIT: AfterSubmit = { text: "Thanks! Your answers were sent." };
export const MAX_REDIRECT_DELAY_SECONDS = 30;

/** A form's draft (forms.draft), and the same fields of its live form. */
export interface FormContent {
  title: string;
  intro: string;
  questions: FormQuestion[];
  design: FormDesign;
  groupId: string | null;
  afterSubmit: AfterSubmit;
  access: FormAccess;
}

/** The builder's New question types, in menu order, and the column type each one creates. */
export const NEW_QUESTION_TYPES = [
  { type: "short_text", name: "Short text", column: "text" },
  { type: "long_text", name: "Long text", column: "long_text" },
  { type: "email", name: "Email", column: "email" },
  { type: "phone", name: "Phone", column: "phone" },
  { type: "number", name: "Number", column: "numbers" },
  { type: "single_choice", name: "Single choice", column: "status" },
  { type: "multiple_choice", name: "Multiple choice", column: "dropdown" },
  { type: "date", name: "Date", column: "date" },
  { type: "rating", name: "Rating", column: "rating" },
  { type: "checkbox", name: "Checkbox", column: "checkbox" },
  { type: "link", name: "Link", column: "link" },
  { type: "file", name: "File", column: "files" },
] as const;
export type NewQuestionType = (typeof NEW_QUESTION_TYPES)[number]["type"];
export const NEW_QUESTION_TYPE_KEYS = NEW_QUESTION_TYPES.map((t) => t.type) as [NewQuestionType, ...NewQuestionType[]];

export const MAX_QUESTIONS = 50;
export const MAX_FORM_FILES = 5;
export const MAX_FORM_FILE_BYTES = 10 * 1024 * 1024;
/** A submission sooner than this after the page loaded is taken for a bot. */
export const MIN_FILL_MS = 3000;
export const RATE_PER_IP_PER_MINUTE = 5;
export const RATE_PER_FORM_PER_HOUR = 100;
/** Submissions the server sends for one signed-in person (support requests), counted per person, not per address. */
export const RATE_PER_PERSON_PER_HOUR = 10;
/** Public form upload starts (each mints a presigned PUT). */
export const RATE_UPLOADS_PER_IP_PER_10_MIN = 30;
export const RATE_UPLOADS_PER_FORM_PER_HOUR = 500;

export const FORM_CLOSED = "This form isn't accepting answers";
export const FORM_SAVE_FAILED = "Something went wrong. Please try again.";
/** The submission is over the limit for one address or for the form. Nothing was saved, and the page keeps the answers. */
export const FORM_LIMITED = "This form is getting too many answers right now, so yours weren't sent. Keep this page open and try again later.";
/** The bot check gave no token in time, so nothing was sent. Reloading empties the form, so it says to copy answers first. */
export const FORM_CHECK_BLOCKED =
  "The check that you're a person hasn't passed, so nothing was sent. Tick its box if you see one, then try again. If you don't see one, copy your answers, turn off any content blocker for this page and reload it.";
/** Cloudflare refused the bot check, or the page sent none. Nothing was saved, and the page starts a new check. */
export const FORM_CHECK_FAILED = "We couldn't check that you're a person, so nothing was sent. Wait for the new check to pass, then try again.";
export const FORM_CREATOR_LEFT = "The person who made this form left the team";
export const REQUIRED_ANSWER = "Please answer this question.";
/** A Phone value: digits, spaces, +, -, (, ), dots, then an optional extension ("ext 2", "x3", "#204"). */
export const PHONE_PATTERN = /^\+?[0-9 ()\-.]{4,25}(?:\s*(?:ext\.?|x|#)\s*[0-9]{1,6})?$/i;
export const PHONE_ANSWER = "Enter a valid phone number.";
/** A submitted choice the form hides. */
export const HIDDEN_CHOICE = "Choose one of the choices shown.";

/**
 * A hidden field people leave empty; bots fill it in. Its name means nothing to autofill: a field that looks like contact
 * details ("_website" did) gets filled by password managers, and the person's real submission is dropped.
 */
export const HONEYPOT_FIELD = "_hp_check";
/** The signed page-load time. */
export const STARTED_FIELD = "_started";
/** Cloudflare Turnstile's widget puts its token in this field. */
export const TURNSTILE_FIELD = "cf-turnstile-response";

export interface FormColumnShape { id: string; title: string; type: string; scope: "item" | "subitem"; settings: Record<string, unknown> }

/** A question as the public page renders it: no board data beyond the column's own choices and limits. */
export interface PublicQuestion {
  columnId: string;
  label: string;
  help: string | null;
  required: boolean;
  /** The column type, or "name" for the item name. */
  type: string;
  /** Status and Priority labels, or Dropdown options, without the hidden ones. */
  options: { id: string; name: string; color: string }[];
  /** Dropdowns that allow several options, Tags and Files. */
  multiple: boolean;
  /** Rating's highest value. */
  max: number | null;
  /** Numbers' unit. */
  unit: string | null;
  /** "buttons" only for Status, Priority and Dropdown questions shown as buttons. */
  display: ChoiceDisplay;
}

export const isFormColumnType = (type: string): type is FormColumnType => (FORM_COLUMN_TYPES as readonly string[]).includes(type);
/** Status, Priority and Dropdown: the column types with choices. */
export const isChoiceType = (type: string) => type === "status" || type === "priority" || type === "dropdown";
const isAccent = (v: unknown): v is FormAccent => typeof v === "string" && (FORM_ACCENTS as readonly string[]).includes(v);
const record = (v: unknown): Record<string, unknown> => (typeof v === "object" && v !== null && !Array.isArray(v) ? (v as Record<string, unknown>) : {});

/** Reads an after-submit value, converting the old { type: "message" } and { type: "redirect" } shapes. */
export function toAfterSubmit(raw: unknown): AfterSubmit {
  const r = record(raw);
  if (r.type === "redirect") {
    return { text: DEFAULT_AFTER_SUBMIT.text, ...(typeof r.url === "string" && r.url !== "" ? { redirectUrl: r.url } : {}) };
  }
  const out: AfterSubmit = { text: typeof r.text === "string" ? r.text : DEFAULT_AFTER_SUBMIT.text };
  if (typeof r.redirectUrl === "string" && r.redirectUrl !== "") out.redirectUrl = r.redirectUrl;
  const delay = r.redirectDelaySeconds;
  if (typeof delay === "number" && Number.isFinite(delay) && delay >= 0.5) out.redirectDelaySeconds = Math.min(Math.round(delay), MAX_REDIRECT_DELAY_SECONDS);
  return out;
}

export function toFormDesign(raw: unknown): FormDesign {
  const r = record(raw);
  return { accent: isAccent(r.accent) ? r.accent : DEFAULT_FORM_DESIGN.accent, band: typeof r.band === "boolean" ? r.band : DEFAULT_FORM_DESIGN.band };
}

/** A question in its stored shape: fixed key order, optional keys only when set. The name question has no display, hidden choices, sync or hidden value. */
export function cleanQuestion(q: FormQuestion): FormQuestion {
  const name = q.columnId === NAME_QUESTION;
  const help = q.help?.trim();
  const hidden = name ? [] : [...new Set(q.hiddenChoices ?? [])].sort();
  const fallback = q.hiddenValue?.fallback?.trim();
  return {
    columnId: q.columnId,
    label: q.label,
    ...(help ? { help } : {}),
    required: q.required,
    ...(!name && q.display === "buttons" ? { display: "buttons" as const } : {}),
    ...(hidden.length > 0 ? { hiddenChoices: hidden } : {}),
    ...(!name && q.syncTitle === true ? { syncTitle: true } : {}),
    ...(!name && q.hidden === true ? { hidden: true as const } : {}),
    ...(!name && q.hiddenValue ? { hiddenValue: { fromParam: q.hiddenValue.fromParam, ...(fallback ? { fallback } : {}) } } : {}),
  };
}

const hiddenValueOf = (raw: unknown): FormQuestion["hiddenValue"] => {
  const r = record(raw);
  if (typeof r.fromParam !== "string") return undefined;
  return { fromParam: r.fromParam, ...(typeof r.fallback === "string" ? { fallback: r.fallback } : {}) };
};

/** Reads a stored draft (or live fields) into one canonical shape. jsonb doesn't keep key order, so compare these. */
export function toFormContent(raw: unknown): FormContent {
  const r = record(raw);
  const questions = Array.isArray(r.questions) ? r.questions.map(record).filter((q) => typeof q.columnId === "string") : [];
  return {
    title: typeof r.title === "string" ? r.title : "",
    intro: typeof r.intro === "string" ? r.intro : "",
    questions: questions.map((q) => cleanQuestion({
      columnId: q.columnId as string,
      label: typeof q.label === "string" ? q.label : "",
      required: q.required === true,
      ...(typeof q.help === "string" ? { help: q.help } : {}),
      ...(q.display === "buttons" ? { display: "buttons" as const } : {}),
      ...(Array.isArray(q.hiddenChoices) ? { hiddenChoices: q.hiddenChoices.filter((id): id is string => typeof id === "string") } : {}),
      ...(q.syncTitle === true ? { syncTitle: true } : {}),
      ...(q.hidden === true ? { hidden: true as const } : {}),
      ...(hiddenValueOf(q.hiddenValue) ? { hiddenValue: hiddenValueOf(q.hiddenValue)! } : {}),
    })),
    design: toFormDesign(r.design),
    groupId: typeof r.groupId === "string" ? r.groupId : null,
    afterSubmit: toAfterSubmit(r.afterSubmit),
    access: r.access === "team" ? "team" : "public",
  };
}

/** Whether two contents are the same form (the draft against the live fields: "has unpublished changes"). */
export const sameContent = (a: FormContent, b: FormContent) => JSON.stringify(toFormContent(a)) === JSON.stringify(toFormContent(b));

/** base, or "base 2", "base 3"… whichever no title in taken uses (ignoring case). */
export function uniqueTitle(base: string, taken: string[]): string {
  const used = new Set(taken.map((t) => t.trim().toLowerCase()));
  if (!used.has(base.trim().toLowerCase())) return base;
  for (let n = 2; ; n++) {
    const title = `${base} ${n}`;
    if (!used.has(title.toLowerCase())) return title;
  }
}

/** The board's columns a form may ask for: item columns of the allowed types. */
export function formColumns(columns: FormColumnShape[]): FormColumnShape[] {
  return columns.filter((c) => c.scope === "item" && isFormColumnType(c.type));
}

/** What a form refers to that the board no longer allows. The picker shows "Needs fixing" when this is not empty. */
export function formProblems(questions: FormQuestion[], columns: FormColumnShape[], creatorIsMember = true): string[] {
  const out: string[] = [];
  if (!creatorIsMember) out.push(FORM_CREATOR_LEFT);
  questions.forEach((q, i) => {
    if (q.columnId === NAME_QUESTION) return;
    const col = columns.find((c) => c.id === q.columnId && c.scope === "item");
    if (!col) out.push(`Question ${i + 1}: the column was deleted`);
    else if (!isFormColumnType(col.type)) out.push(`Question ${i + 1}: ${col.title} is a ${col.type} column, which forms can't ask for`);
  });
  return out;
}

interface Choice { id: string; name: string; color: string }
const choicesOf = (col: FormColumnShape): Choice[] => {
  const raw = col.type === "dropdown" ? col.settings.options : col.settings.labels;
  return Array.isArray(raw) ? (raw as Choice[]).map(({ id, name, color }) => ({ id, name, color })) : [];
};

/**
 * The questions the public page shows, in order. Questions whose column is gone or not allowed are left out, and so are
 * hidden choices. Hidden questions are never shown: toHiddenFields lists them.
 */
export function toPublicQuestions(questions: FormQuestion[], columns: FormColumnShape[]): PublicQuestion[] {
  const out: PublicQuestion[] = [];
  for (const q of questions) {
    if (q.hidden) continue;
    const base = { columnId: q.columnId, label: q.label, help: q.help?.trim() ? q.help.trim() : null, required: q.required };
    if (q.columnId === NAME_QUESTION) {
      out.push({ ...base, required: true, type: NAME_QUESTION, options: [], multiple: false, max: null, unit: null, display: "dropdown" });
      continue;
    }
    const col = columns.find((c) => c.id === q.columnId && c.scope === "item");
    if (!col || !isFormColumnType(col.type)) continue;
    const s = col.settings;
    const choices = isChoiceType(col.type);
    const hidden = new Set(q.hiddenChoices ?? []);
    out.push({
      ...base,
      type: col.type,
      options: choices ? choicesOf(col).filter((o) => !hidden.has(o.id)) : [],
      multiple: col.type === "dropdown" ? s.multiple !== false : col.type === "tags" || col.type === "files",
      max: col.type === "rating" ? (typeof s.max === "number" ? s.max : 5) : null,
      unit: col.type === "numbers" && typeof s.unit === "string" && s.unit !== "" ? s.unit : null,
      display: choices && q.display === "buttons" ? "buttons" : "dropdown",
    });
  }
  return out;
}

export const MAX_HIDDEN_LENGTH = 100;

/** A hidden question as the public page needs it: which field to fill from which URL parameter. */
export interface HiddenField { columnId: string; param: string; fallback: string | null }

export function toHiddenFields(questions: FormQuestion[], columns: FormColumnShape[]): HiddenField[] {
  return questions.flatMap((q) => {
    if (!q.hidden || !q.hiddenValue) return [];
    const col = columns.find((c) => c.id === q.columnId && c.scope === "item");
    if (!col || col.type !== "text") return [];
    return [{ columnId: q.columnId, param: q.hiddenValue.fromParam, fallback: q.hiddenValue.fallback ?? null }];
  });
}
