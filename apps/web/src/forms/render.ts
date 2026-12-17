import {
  HONEYPOT_FIELD, type HiddenField, MAX_FORM_FILE_BYTES, MAX_FORM_FILES, MAX_HIDDEN_LENGTH, NAME_QUESTION, PHONE_ANSWER, PHONE_PATTERN,
  type PublicQuestion, REQUIRED_ANSWER, STARTED_FIELD, TURNSTILE_FIELD,
} from "@tuesday/core/form-text";

export type InputKind =
  | "text" | "textarea" | "email" | "tel" | "url" | "number" | "rating" | "date" | "select" | "choices" | "buttons" | "toggles" | "tags" | "checkbox" | "files";

/**
 * The input each column type gets. Status, Priority and single Dropdowns are a select, or a row of radio buttons when shown
 * as buttons; several-option Dropdowns are checkboxes, or a row of toggle buttons.
 */
export function inputFor(q: Pick<PublicQuestion, "type" | "multiple" | "display">): InputKind {
  const buttons = q.display === "buttons";
  switch (q.type) {
    case NAME_QUESTION:
    case "text": return "text";
    case "long_text": return "textarea";
    case "email": return "email";
    case "phone": return "tel";
    case "link": return "url";
    case "numbers": return "number";
    case "rating": return "rating";
    case "date": return "date";
    case "status":
    case "priority": return buttons ? "buttons" : "select";
    case "dropdown": return q.multiple ? (buttons ? "toggles" : "choices") : (buttons ? "buttons" : "select");
    case "tags": return "tags";
    case "checkbox": return "checkbox";
    case "files": return "files";
    default: return "text";
  }
}

/** The HTML field name of a question's input. */
export const fieldName = (columnId: string) => `q_${columnId}`;

/** Hidden questions' values from the page's URL parameters (the first of a repeated one), trimmed and capped, else the fallback. */
export function hiddenValues(hidden: HiddenField[], params: Record<string, string | string[] | undefined>): Record<string, string> {
  const out: Record<string, string> = {};
  for (const h of hidden) {
    const raw = params[h.param];
    const v = (Array.isArray(raw) ? raw[0] : raw)?.trim().slice(0, MAX_HIDDEN_LENGTH) || h.fallback || "";
    if (v) out[h.columnId] = v;
  }
  return out;
}

export interface ParsedSubmission {
  answers: Record<string, unknown>;
  files: { columnId: string; file: File }[];
  /** Signed upload tokens sent in a Files question's place (the file went to storage first). */
  uploads: { columnId: string; upload: string }[];
  honeypot: string;
  started: string;
  turnstileToken: string | null;
}

/** A number written with thousands commas: 1,200 or 12,500.5. */
const THOUSANDS = /^-?\d{1,3}(?:,\d{3})+(?:\.\d+)?$/;

const text = (v: FormDataEntryValue | null) => (typeof v === "string" ? v.trim() : "");

/**
 * The form's fields as answers in each column's own format, keyed by column id ("name" for the item name). Empty answers
 * are left out. hidden: the form's hidden fields, sent as typed (the server trims, caps and applies the fallback).
 */
export function parseSubmission(questions: PublicQuestion[], data: FormData, hidden: HiddenField[] = []): ParsedSubmission {
  const answers: Record<string, unknown> = {};
  const files: ParsedSubmission["files"] = [];
  const uploads: ParsedSubmission["uploads"] = [];
  for (const q of questions) {
    const name = fieldName(q.columnId);
    const kind = inputFor(q);
    if (kind === "files") {
      for (const v of data.getAll(name)) {
        if (v instanceof File) {
          if (v.size > 0) files.push({ columnId: q.columnId, file: v });
        } else if (v) uploads.push({ columnId: q.columnId, upload: v });
      }
      continue;
    }
    if (kind === "choices" || kind === "toggles") {
      const ids = data.getAll(name).filter((v): v is string => typeof v === "string" && v !== "");
      if (ids.length) answers[q.columnId] = ids;
      continue;
    }
    if (kind === "checkbox") {
      if (data.get(name) === "on") answers[q.columnId] = true;
      continue;
    }
    const raw = text(data.get(name));
    if (raw === "") continue;
    switch (kind) {
      case "number":
      case "rating": {
        // "1,200" is a thousand and two hundred; a comma anywhere else stays, so the check names it.
        const n = Number(THOUSANDS.test(raw) ? raw.replaceAll(",", "") : raw);
        // A non-number goes through as typed, so the server's check names it.
        answers[q.columnId] = Number.isFinite(n) ? n : raw;
        break;
      }
      case "date": answers[q.columnId] = { date: raw }; break;
      case "url": answers[q.columnId] = { url: raw }; break;
      case "tags": {
        const tags = [...new Set(raw.split(",").map((t) => t.trim()).filter(Boolean))];
        if (tags.length) answers[q.columnId] = tags;
        break;
      }
      case "select":
      case "buttons": answers[q.columnId] = q.type === "dropdown" ? [raw] : raw; break;
      default: answers[q.columnId] = raw;
    }
  }
  for (const h of hidden) {
    const raw = text(data.get(fieldName(h.columnId)));
    if (raw) answers[h.columnId] = raw;
  }
  return {
    answers,
    files,
    uploads,
    honeypot: text(data.get(HONEYPOT_FIELD)),
    started: text(data.get(STARTED_FIELD)),
    turnstileToken: text(data.get(TURNSTILE_FIELD)) || null,
  };
}

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const LINK = /^https?:\/\/[^\s/]+\.[^\s]+/;

/** What the browser checks before sending. The server checks again with each column type's own rules (phones with the same one). */
export function clientErrors(questions: PublicQuestion[], parsed: Pick<ParsedSubmission, "answers" | "files">): Record<string, string> {
  const errors: Record<string, string> = {};
  for (const q of questions) {
    const kind = inputFor(q);
    const value = parsed.answers[q.columnId];
    const files = parsed.files.filter((f) => f.columnId === q.columnId);
    const answered = kind === "files" ? files.length > 0 : value !== undefined;
    if (!answered) {
      if (q.required) errors[q.columnId] = REQUIRED_ANSWER;
      continue;
    }
    if (kind === "email" && !EMAIL.test(String(value))) errors[q.columnId] = "Enter a valid email address.";
    else if (kind === "tel" && !PHONE_PATTERN.test(String(value))) errors[q.columnId] = PHONE_ANSWER;
    else if (kind === "url" && !LINK.test(String((value as { url?: unknown }).url ?? ""))) errors[q.columnId] = "Enter a full link, like https://example.com.";
    else if ((kind === "number" || kind === "rating") && typeof value !== "number") errors[q.columnId] = "Enter a number.";
    else if (kind === "files" && files.length > MAX_FORM_FILES) errors[q.columnId] = `Attach at most ${MAX_FORM_FILES} files.`;
    else if (kind === "files" && files.some((f) => f.file.size > MAX_FORM_FILE_BYTES)) errors[q.columnId] = "Each file can be at most 10 MB.";
  }
  return errors;
}

/** The submitter's IP for the rate limit: the first X-Forwarded-For hop, else X-Real-IP. */
export function clientIp(headers: Headers): string | null {
  const forwarded = headers.get("x-forwarded-for")?.split(",")[0]?.trim();
  return forwarded || headers.get("x-real-ip")?.trim() || null;
}
