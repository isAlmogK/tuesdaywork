import { randomUUID } from "node:crypto";
import { and, count, eq, gt, lt } from "drizzle-orm";
import { ownTx } from "../automations/own.ts";
import { validateValues } from "../columns/validate.ts";
import { formSubmissions } from "../db/schema/forms.ts";
import {
  type AfterSubmit, type FormQuestion, HIDDEN_CHOICE, isChoiceType, isFormColumnType, MAX_FORM_FILE_BYTES, MAX_FORM_FILES, MAX_HIDDEN_LENGTH,
  MIN_FILL_MS, NAME_QUESTION, PHONE_ANSWER, RATE_PER_FORM_PER_HOUR, RATE_PER_IP_PER_MINUTE, RATE_PER_PERSON_PER_HOUR, REQUIRED_ANSWER, toAfterSubmit,
} from "../form-text.ts";
import { TuesdayError } from "../runtime/errors.ts";
import { roleFromMemberRole } from "../runtime/roles.ts";
import { type RunDeps, runAction } from "../runtime/run.ts";
import { withAccount } from "../runtime/tenant.ts";
import type { Actor } from "../runtime/types.ts";
import { fileKey } from "../storage/storage.ts";
import { type FormColumnRow, type FormSession, type LoadedForm, loadFormByToken } from "./public.ts";
import { formStartAge, hashFormUser, hashIp, type TurnstileVerifier } from "./spam.ts";

export interface SubmitDeps extends RunDeps {
  /** Signs the load time and keys the IP hashes (the web app passes BETTER_AUTH_SECRET). */
  formSecret: string;
  /** Set when Turnstile is set up; absent: no Turnstile check. */
  turnstile?: TurnstileVerifier;
  now?: () => Date;
}
/** A form answer's file, already sent to storage under `key` (an incoming key) by the browser. */
export interface FormUpload { columnId: string; name: string; mime: string; size: number; key: string }
export interface SubmitMeta {
  ip: string | null; honeypot: string; started: string; turnstileToken: string | null; session: FormSession | null;
  /**
   * Set only by server code, for a signed-in person it has identified (support requests). Skips the honeypot, load time
   * and Turnstile checks, and the limit counts by person (RATE_PER_PERSON_PER_HOUR) instead of by address. Never built
   * from anything a browser sends.
   */
  trusted?: { userId: string };
}
export type SubmitResult =
  | { ok: true; afterSubmit: AfterSubmit }
  | { ok: false; reason: "unavailable" | "sign_in" | "error" }
  /** Turnstile refused the check. Told to the person, since real people fail it too (a blocker, or a check still running). */
  | { ok: false; reason: "check" }
  /** Over a limit. Told to the person, since real people reach one too (several tries, or a busy or attacked form). */
  | { ok: false; reason: "limited" }
  | { ok: false; reason: "invalid"; fields: Record<string, string> };
export interface SubmitOptions { onJobsQueued?(accountId: string, count: number): void }

interface Checked { name: string; values: Record<string, unknown>; files: FormUpload[]; fields: Record<string, string> }

const MINUTE_MS = 60_000;
const HOUR_MS = 60 * MINUTE_MS;
const DAY_MS = 24 * HOUR_MS;

const isEmpty = (v: unknown) => v === undefined || v === null || v === "" || v === false || (Array.isArray(v) && v.length === 0);

function friendly(col: FormColumnRow, err: unknown): string {
  switch (col.type) {
    case "email": return "Enter a valid email address.";
    case "phone": return PHONE_ANSWER;
    case "link": return "Enter a full link, like https://example.com.";
    case "numbers": return "Enter a number.";
    case "date": return "Enter a valid date.";
    default: return err instanceof TuesdayError ? err.message : "This answer isn't valid.";
  }
}

/** Required answers, each value by its column type's own rules, and the file limits. Errors are keyed by column id. */
export function checkFormAnswers(questions: FormQuestion[], cols: FormColumnRow[], answers: Record<string, unknown>, uploads: FormUpload[]): Checked {
  const out: Checked = { name: "", values: {}, files: [], fields: {} };
  for (const q of questions) {
    if (q.columnId === NAME_QUESTION) {
      const raw = answers[NAME_QUESTION];
      const name = typeof raw === "string" ? raw.trim() : "";
      if (!name) out.fields[NAME_QUESTION] = REQUIRED_ANSWER;
      else if (name.length > 500) out.fields[NAME_QUESTION] = "Use at most 500 characters.";
      out.name = name;
      continue;
    }
    const col = cols.find((c) => c.id === q.columnId);
    if (!col || !isFormColumnType(col.type)) continue;
    if (q.hidden) {
      // Hidden Text questions: never required; the page's value, trimmed and capped, or the fallback.
      if (col.type !== "text") continue;
      const raw = answers[col.id];
      const given = Array.isArray(raw) ? raw[0] : raw;
      const v = typeof given === "string" ? given.trim().slice(0, MAX_HIDDEN_LENGTH) : "";
      const value = v || q.hiddenValue?.fallback?.trim() || "";
      if (value) out.values[col.id] = value;
      continue;
    }
    if (col.type === "files") {
      const files = uploads.filter((u) => u.columnId === col.id && u.size > 0);
      if (files.length === 0) {
        if (q.required) out.fields[col.id] = REQUIRED_ANSWER;
      } else if (files.length > MAX_FORM_FILES) out.fields[col.id] = `Attach at most ${MAX_FORM_FILES} files.`;
      else if (files.some((f) => f.size > MAX_FORM_FILE_BYTES)) out.fields[col.id] = "Each file can be at most 10 MB.";
      else out.files.push(...files);
      continue;
    }
    const value = answers[col.id];
    if (isEmpty(value)) {
      if (q.required) out.fields[col.id] = REQUIRED_ANSWER;
      continue;
    }
    if (isChoiceType(col.type) && q.hiddenChoices?.length) {
      const picked = Array.isArray(value) ? value : [value];
      if (picked.some((v) => q.hiddenChoices!.includes(String(v)))) {
        out.fields[col.id] = HIDDEN_CHOICE;
        continue;
      }
    }
    try {
      Object.assign(out.values, validateValues([col], { [col.id]: value }, new Set()));
    } catch (err) {
      out.fields[col.id] = friendly(col, err);
    }
  }
  return out;
}

/**
 * Why a submission was dropped, as a warning so it shows in the host's logs (most dropped ones look sent to the person,
 * so this is the only trace of them). Never the answers.
 */
const dropped = (formId: string, why: string) => console.warn(`[tuesday] form ${formId}: submission dropped (${why})`);

/** Who a submission counts against: a hashed key, and how many it may send in what window. */
interface Limit { key: string; windowMs: number; max: number }

/** Counts recent submissions in Postgres and records this one (not yet accepted). Null when a limit is reached. */
async function admit(deps: SubmitDeps, accountId: string, formId: string, limit: Limit, now: Date): Promise<string | null> {
  return withAccount(deps.db, accountId, async (tx) => {
    const { own } = ownTx(tx, accountId);
    const mine = and(own(formSubmissions), eq(formSubmissions.formId, formId));
    await tx.delete(formSubmissions)
      .where(and(mine, eq(formSubmissions.accepted, false), lt(formSubmissions.createdAt, new Date(now.getTime() - DAY_MS))));
    const [perKey] = await tx.select({ n: count() }).from(formSubmissions)
      .where(and(mine, eq(formSubmissions.ipHash, limit.key), gt(formSubmissions.createdAt, new Date(now.getTime() - limit.windowMs))));
    const [perForm] = await tx.select({ n: count() }).from(formSubmissions)
      .where(and(mine, gt(formSubmissions.createdAt, new Date(now.getTime() - HOUR_MS))));
    if ((perKey?.n ?? 0) >= limit.max || (perForm?.n ?? 0) >= RATE_PER_FORM_PER_HOUR) return null;
    const [row] = await tx.insert(formSubmissions).values({ accountId, formId, ipHash: limit.key, createdAt: now }).returning({ id: formSubmissions.id });
    return row!.id;
  });
}

/**
 * Stores the files, then creates the item and records the files through runAction as the form's creator (via "form").
 * Any failure removes what was saved, so trying again doesn't leave a half-saved item.
 */
async function save(deps: SubmitDeps, loaded: LoadedForm, checked: Checked, submissionId: string, opts: SubmitOptions): Promise<boolean> {
  const { form, accountId } = loaded;
  const actor: Actor = { userId: form.createdBy, role: roleFromMemberRole(loaded.creatorRole!), via: "form", formId: form.id };
  const run = (name: string, input: unknown) =>
    runAction(deps, { name, input, accountId, actor }, { onJobsQueued: (n) => opts.onJobsQueued?.(accountId, n) });
  const stored: { upload: FormUpload; fileId: string }[] = [];
  let itemId: string | null = null;
  try {
    if (checked.files.length > 0 && !deps.storage) throw new Error("File storage isn't set up on this server");
    for (const upload of checked.files) {
      if ((await deps.storage!.size(upload.key)) !== upload.size) throw new Error("A form upload is missing or the wrong size");
      const fileId = randomUUID();
      await deps.storage!.move(upload.key, fileKey(fileId));
      stored.push({ upload, fileId });
    }
    const item = (await run("items.create", {
      boardId: form.boardId, ...(form.groupId ? { groupId: form.groupId } : {}), name: checked.name, values: checked.values,
    })) as { id: string };
    itemId = item.id;
    for (const { upload, fileId } of stored) {
      await run("files.create", {
        fileId, name: upload.name || "file", ...(upload.mime ? { mime: upload.mime } : {}), size: upload.size, itemId: item.id, columnId: upload.columnId,
      });
    }
    await withAccount(deps.db, accountId, (tx) => tx.update(formSubmissions).set({ accepted: true, itemId: item.id })
      .where(and(ownTx(tx, accountId).own(formSubmissions), eq(formSubmissions.id, submissionId))));
    return true;
  } catch (err) {
    console.error("[tuesday] saving a form submission failed", form.id, err instanceof Error ? err.message : String(err));
    if (itemId) await run("items.delete", { itemId }).catch(() => undefined);
    for (const { fileId } of stored) await deps.storage?.delete(fileKey(fileId)).catch(() => undefined);
    return false;
  }
}

/**
 * A public submission: find the form by token, check access, run the spam checks, check the answers, then save. A failed
 * spam check saves nothing. The honeypot and fill time look sent; a limit answers "limited" and Turnstile "check". Never
 * throws. With meta.trusted (server code only), the spam checks are skipped and the limit counts by person.
 */
export async function submitForm(
  deps: SubmitDeps, token: string, answers: Record<string, unknown>, uploads: FormUpload[], meta: SubmitMeta, opts: SubmitOptions = {},
): Promise<SubmitResult> {
  try {
    const now = deps.now?.() ?? new Date();
    const loaded = await loadFormByToken(deps.db, token, { plans: deps.plans });
    if (!loaded || !loaded.form.enabled) return { ok: false, reason: "unavailable" };
    const { form, accountId } = loaded;
    if (!loaded.creatorRole) {
      dropped(form.id, "the form's creator left the team");
      return { ok: false, reason: "unavailable" };
    }
    if (form.access === "team" && meta.session?.accountId !== accountId) return { ok: false, reason: "sign_in" };
    const looksSent: SubmitResult = { ok: true, afterSubmit: toAfterSubmit(form.afterSubmit) };
    const trusted = typeof meta.trusted?.userId === "string" && meta.trusted.userId !== "" ? meta.trusted : null;
    if (!trusted && meta.honeypot.trim() !== "") {
      dropped(form.id, "honeypot");
      return looksSent;
    }
    const age = trusted ? null : formStartAge(deps.formSecret, token, meta.started, now);
    if (!trusted && (age === null || age < MIN_FILL_MS)) {
      dropped(form.id, age === null ? "missing or forged load time" : "filled in too fast");
      return looksSent;
    }
    const checked = checkFormAnswers(form.questions, loaded.columns, answers, uploads);
    if (Object.keys(checked.fields).length > 0) return { ok: false, reason: "invalid", fields: checked.fields };
    const limit: Limit = trusted
      ? { key: hashFormUser(deps.formSecret, trusted.userId), windowMs: HOUR_MS, max: RATE_PER_PERSON_PER_HOUR }
      : { key: hashIp(deps.formSecret, meta.ip), windowMs: MINUTE_MS, max: RATE_PER_IP_PER_MINUTE };
    const submissionId = await admit(deps, accountId, form.id, limit, now);
    if (!submissionId) {
      dropped(form.id, "rate limit");
      return { ok: false, reason: "limited" };
    }
    if (deps.turnstile && !trusted) {
      try {
        if (!(await deps.turnstile.verify(meta.turnstileToken ?? "", meta.ip))) {
          dropped(form.id, meta.turnstileToken ? "turnstile, token refused" : "turnstile, no token");
          return { ok: false, reason: "check" };
        }
      } catch (err) {
        console.error("[tuesday] checking a form's Turnstile token failed", form.id, err instanceof Error ? err.message : String(err));
        return { ok: false, reason: "error" };
      }
    }
    return (await save(deps, loaded, checked, submissionId, opts)) ? looksSent : { ok: false, reason: "error" };
  } catch (err) {
    console.error("[tuesday] a form submission failed", err instanceof Error ? err.message : String(err));
    return { ok: false, reason: "error" };
  }
}
