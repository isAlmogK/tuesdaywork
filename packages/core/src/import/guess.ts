import { isDay } from "./check.ts";

export const MAX_STATUS_LABELS = 10;
export interface GuessedColumn { type: "date" | "timeline" | "numbers" | "people" | "email" | "link" | "status" | "priority" | "long_text" | "text"; labels: string[] }

const NUMBER = /^-?(\d{1,3}(,\d{3})+|\d+)(\.\d+)?$/;
const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const URL_RE = /^https?:\/\/\S+$/i;
// Titles that name the people doing the work; emails under them are members, not contacts.
const PERSON_TITLE = /\b(owners?|assignees?|assigned|persons?|people|responsible|reviewers?|members?)\b/i;
const isEmailList = (v: string) => v.split(",").every((e) => EMAIL.test(e.trim()));
// IDs, phone numbers and codes look like numbers but lose data as one: a leading zero, or more digits than a double keeps.
const LEADING_ZERO = /^-?0\d/;
const MAX_NUMBER_DIGITS = 15;
const isNumber = (v: string) => NUMBER.test(v) && !LEADING_ZERO.test(v) && v.replace(/\D/g, "").length <= MAX_NUMBER_DIGITS;
// monday keeps Priority as a status column; titled so, it comes in as a real Priority.
const PRIORITY_TITLE = /^\s*priority\s*$/i;
// Fewer values than this can't show a repeating set of labels (a 2-row sheet with the same text twice isn't a status).
const MIN_STATUS_VALUES = 3;

/** "2026-12-01 to 2026-12-05", as a board's own CSV export writes a timeline, or null. */
export function dayRange(text: string): { from: string; to: string } | null {
  const [from, to, more] = text.trim().split(" to ");
  return from && to && more === undefined && isDay(from) && isDay(to) && from <= to ? { from, to } : null;
}

/**
 * A column's type from its title and cell texts (empty cells ignored): all dates, "day to day" timelines or numbers; emails (one or more per
 * cell) under a person title such as "Owner" become People; else all emails or links; else up to 10
 * different short values that repeat (in 3 or more cells) become a status with those labels; else long or multi-line
 * text, else text. Numbers with a leading zero or over 15 digits stay text. A status titled "Priority" is a priority.
 */
export function guessColumn(values: readonly string[], title = ""): GuessedColumn {
  const filled = values.map((v) => v.trim()).filter((v) => v !== "");
  if (filled.length === 0) return { type: "text", labels: [] };
  if (filled.every(isDay)) return { type: "date", labels: [] };
  if (filled.every((v) => dayRange(v) !== null)) return { type: "timeline", labels: [] };
  if (filled.every(isNumber)) return { type: "numbers", labels: [] };
  if (PERSON_TITLE.test(title) && filled.every(isEmailList)) return { type: "people", labels: [] };
  if (filled.every((v) => EMAIL.test(v))) return { type: "email", labels: [] };
  if (filled.every((v) => URL_RE.test(v))) return { type: "link", labels: [] };
  const seen = new Set<string>();
  const distinct = filled.filter((v) => (seen.has(v.toLowerCase()) ? false : (seen.add(v.toLowerCase()), true)));
  const repeats = filled.length >= MIN_STATUS_VALUES && distinct.length < filled.length;
  if (repeats && distinct.length <= MAX_STATUS_LABELS && distinct.every((v) => v.length <= 40 && !v.includes("\n"))) {
    return { type: PRIORITY_TITLE.test(title) ? "priority" : "status", labels: distinct };
  }
  if (filled.some((v) => v.length > 200 || v.includes("\n"))) return { type: "long_text", labels: [] };
  return { type: "text", labels: [] };
}
