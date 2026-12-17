import { INTERESTS, LOOKUP_FIELDS, type Interest, type LookupFields } from "../automation-text.ts";
import type { WebhookDeps } from "../automations/webhook.ts";

/** What a lookup answers. found false: the source doesn't know the sender. repliedAt: when the source last saw a reply (Instantly). */
export interface LookupResult extends LookupFields { found: boolean; interest: Interest | ""; repliedAt?: string }
export interface LookupRequest { email: string; name: string; subject: string; mailbox: string; board: { id: string; name: string } }

/** The source said no to the key or the request: not worth a retry, and its admin has to fix it. */
export class LookupRefused extends Error {
  constructor(public reason: string) {
    super(reason);
    this.name = "LookupRefused";
  }
}
/** The source couldn't be reached, was busy or answered 5xx: worth a retry. */
export class LookupTrouble extends Error {
  constructor(message: string) {
    super(message);
    this.name = "LookupTrouble";
  }
}

export type FetchLike = (url: string, init: { method: string; headers: Record<string, string>; body?: string; signal: AbortSignal }) => Promise<{ status: number; json(): Promise<unknown> }>;
/** secret decrypts the stored keys. fetch reaches Instantly. webhook sends custom URL lookups (default: the env's guarded sender). */
export interface LookupRuntime { secret: string; fetch: FetchLike; webhook?: WebhookDeps }

export const LOOKUP_TIMEOUT_MS = 10_000;
export const MAX_LOOKUP_TEXT = 500;
export const MAX_LOOKUP_FIELDS = 50;
export const MAX_LOOKUP_ANSWER_BYTES = 64 * 1024;

const EMPTY: LookupFields = { firstName: "", lastName: "", name: "", company: "", title: "", website: "", phone: "", linkedin: "", campaign: "", interest: "", fields: {} };
export const NOT_FOUND: LookupResult = { ...EMPTY, found: false, interest: "" };

const text = (v: unknown): string => (typeof v === "string" ? v : typeof v === "number" || typeof v === "boolean" ? String(v) : "").trim().slice(0, MAX_LOOKUP_TEXT);
const SNAKE: Record<string, string> = { firstName: "first_name", lastName: "last_name" };

/**
 * A lookup answer from outside, made safe: strings only, cut at 500 characters, at most 50 extra fields, and an
 * interest outside the list becomes "other". Accepts camelCase and snake_case names. Anything else is not found.
 */
export function cleanResult(raw: unknown): LookupResult {
  if (typeof raw !== "object" || raw === null || Array.isArray(raw)) return NOT_FOUND;
  const o = raw as Record<string, unknown>;
  if (o.found === false) return NOT_FOUND;
  const out: LookupResult = { ...EMPTY, fields: {}, found: true, interest: "" };
  for (const field of LOOKUP_FIELDS) {
    if (field === "interest") continue;
    out[field] = text(o[field] ?? o[SNAKE[field] ?? field]);
  }
  if (!out.name) out.name = [out.firstName, out.lastName].filter(Boolean).join(" ");
  const interest = text(o.interest).toLowerCase().replace(/[\s-]+/g, "_");
  out.interest = interest === "" ? "" : (INTERESTS as readonly string[]).includes(interest) ? (interest as Interest) : "other";
  if (typeof o.fields === "object" && o.fields !== null && !Array.isArray(o.fields)) {
    for (const [name, value] of Object.entries(o.fields as Record<string, unknown>).slice(0, MAX_LOOKUP_FIELDS)) {
      const key = name.trim().slice(0, 80);
      if (key && text(value)) out.fields[key] = text(value);
    }
  }
  return out;
}
