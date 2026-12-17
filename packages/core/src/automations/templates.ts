import { CREATOR, fillTemplate, isMailVariable, SENDER_EMAIL, TODAY, variablesIn } from "../automation-text.ts";
import { columnTypes, type ColumnType } from "../columns/types.ts";

export interface TemplateColumn { id: string; type: string; title: string }

/** Column types whose value is plain text an email rule can write variables into. */
const TEXT_TYPES = new Set(["text", "long_text", "email", "phone"]);
const hasBraces = (v: unknown): v is string => typeof v === "string" && v.includes("{");
const linkUrl = (v: unknown): unknown => (typeof v === "object" && v !== null ? (v as { url?: unknown }).url : undefined);
const HAS_SCHEME = /^[a-z][a-z0-9+.-]*:\/\//i;
const WEB_SCHEME = /^https?:\/\//i;

const ISO_DAY = /^\d{4}-\d{2}-\d{2}$/;

/**
 * True for a value an email rule fills when it runs: a text, email, phone or link value with `{variables}`, "today" or a
 * variable such as `{reply.follow_up}` in a Date column, or "creator" (the rule's creator) in a People column. Everything
 * else is saved as it is.
 */
export function isRunValue(col: TemplateColumn, v: unknown): boolean {
  if (col.type === "date") return v === TODAY || hasBraces(v);
  if (col.type === "people") return v === CREATOR;
  if (TEXT_TYPES.has(col.type)) return hasBraces(v);
  if (col.type === "link") return hasBraces(linkUrl(v));
  return false;
}

const textsOf = (col: TemplateColumn, v: unknown): string[] => {
  if (col.type === "link") return [linkUrl(v), (v as { text?: unknown }).text].filter((s): s is string => typeof s === "string");
  return typeof v === "string" ? [v] : [];
};

/** fixed: the values that can be checked against their columns now. problems: variables that don't exist. */
export function splitValues(cols: TemplateColumn[], values: Record<string, unknown>): { fixed: Record<string, unknown>; problems: string[] } {
  const fixed: Record<string, unknown> = {};
  const problems: string[] = [];
  for (const [id, v] of Object.entries(values)) {
    const col = cols.find((c) => c.id === id);
    if (!col || !isRunValue(col, v)) {
      fixed[id] = v;
      continue;
    }
    for (const name of textsOf(col, v).flatMap(variablesIn)) {
      if (!isMailVariable(name)) problems.push(`${col.title}: {${name}} isn't a variable. Use {sender.email}, {sender.name}, {lookup.company} and the like.`);
    }
  }
  return { fixed, problems };
}

/** Whether these values put the sender's address in an Email column: what lets the sender's mail land on the item. */
export function usesSenderEmail(cols: TemplateColumn[], values: Record<string, unknown>): boolean {
  return Object.entries(values).some(([id, v]) =>
    cols.find((c) => c.id === id)?.type === "email" && typeof v === "string" && v.trim().toLowerCase() === SENDER_EMAIL);
}

const fits = (col: TemplateColumn, value: unknown): boolean => columnTypes[col.type as ColumnType]?.value?.safeParse(value).success === true;

/**
 * The values to create the item with: variables filled, "today" and "creator" resolved. A value that ends up empty,
 * or that doesn't fit its column (a phone with letters, a website that isn't a URL), is left out, so one odd field
 * from a lookup never stops the lead from being created.
 */
export function fillValues(
  cols: TemplateColumn[], values: Record<string, unknown>, ctx: { mail: Record<string, string>; board: string; today: string; creator: string },
): Record<string, unknown> {
  const fill = (text: string) => fillTemplate(text, { item: "", board: ctx.board, mail: ctx.mail }).trim();
  const out: Record<string, unknown> = {};
  for (const [id, v] of Object.entries(values)) {
    const col = cols.find((c) => c.id === id);
    if (!col || !isRunValue(col, v)) {
      out[id] = v;
      continue;
    }
    let value: unknown;
    if (col.type === "date") {
      // A variable fills a Date column only with a day, such as the follow-up day the AI read; anything else leaves it unset.
      const day = v === TODAY ? ctx.today : fill(v as string);
      value = ISO_DAY.test(day) ? { date: day } : "";
    }
    else if (col.type === "people") value = [ctx.creator];
    else if (col.type === "link") {
      const url = fill(String(linkUrl(v)));
      const text = typeof (v as { text?: unknown }).text === "string" ? fill((v as { text: string }).text) : "";
      // A web address only: what a lookup or a sender's subject filled in is never another scheme's link.
      const web = WEB_SCHEME.test(url) ? url : HAS_SCHEME.test(url) ? "" : `https://${url}`;
      value = web ? { url: web, ...(text ? { text } : {}) } : "";
    } else value = fill(v as string);
    if (value !== "" && fits(col, value)) out[id] = value;
  }
  return out;
}
